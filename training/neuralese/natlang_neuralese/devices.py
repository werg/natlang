"""Multi-backend device selection, synchronization, autocast, and XLA-safe metric helpers.

Supports ``cpu``, ``cuda[:N]``, and native TorchTPU ``tpu[:N]`` (matching ``chunky/runtime/backend.py``)
without requiring ``torch_xla`` when running on CPU or CUDA.
"""
from __future__ import annotations

import re
from collections.abc import Mapping
from contextlib import AbstractContextManager, nullcontext
from typing import Literal

import torch
from torch import Tensor

BackendKind = Literal["cpu", "cuda", "tpu"]


def detect_backend(device: str | torch.device) -> BackendKind:
    """Classify a device spec (``cpu``, ``cuda[:N]``, ``tpu[:N]``) without requiring registration."""
    kind, separator, index = str(device).partition(":")
    if kind == "cpu" and not separator:
        return "cpu"
    if kind in ("cuda", "tpu") and (
        not separator or re.fullmatch(r"0|[1-9][0-9]*", index)
    ):
        return kind  # type: ignore[return-value]
    raise ValueError(
        f"Unsupported device {device!s}; expected auto, cpu, cuda[:N], or tpu[:N]"
    )


def tpu_available() -> bool:
    """Return whether native TorchTPU is available via the public ``torch.accelerator`` API."""
    acc = getattr(torch, "accelerator", None)
    if acc is not None and hasattr(acc, "is_available") and acc.is_available():
        current = getattr(acc, "current_accelerator", lambda: None)()
        if getattr(current, "type", None) == "tpu":
            return True
    tpu = getattr(torch, "tpu", None)
    if tpu is not None and callable(getattr(tpu, "is_available", None)):
        try:
            return bool(tpu.is_available())
        except RuntimeError:
            return False
    return False


def is_tpu_device(device: str | torch.device) -> bool:
    """Return whether ``device`` selects native TorchTPU."""
    if not isinstance(device, str):
        return device.type == "tpu"
    if device == "auto":
        return tpu_available()
    try:
        return detect_backend(device) == "tpu"
    except ValueError:
        return False


def is_cuda_device(device: str | torch.device) -> bool:
    """Return whether ``device`` selects CUDA."""
    if not isinstance(device, str):
        return device.type == "cuda"
    if device == "auto":
        return (not tpu_available()) and torch.cuda.is_available()
    try:
        return detect_backend(device) == "cuda"
    except ValueError:
        return False


def auto_device(min_free_gb: float = 4.0) -> str:
    """``tpu`` on a native TorchTPU host, else ``cuda`` when CUDA has ``min_free_gb`` free, else ``cpu``.

    On unified memory (the DGX) CUDA's free memory is the system's, so there is room on the GPU whenever there is room
    for the CPU; on a discrete GPU that training is using, the model falls back to the CPU. ``CUDA_VISIBLE_DEVICES=``
    hides the GPU and so selects the CPU.
    """
    if tpu_available():
        return "tpu"
    if not torch.cuda.is_available():
        return "cpu"
    free, _ = torch.cuda.mem_get_info()
    return "cuda" if free >= min_free_gb * 2**30 else "cpu"


def _configure_cuda_fast_math() -> None:
    """Enable TF32 Tensor Cores on Ampere/Ada/Hopper/Blackwell GPUs for FP32 matmuls."""
    if not torch.cuda.is_available():
        return
    torch.set_float32_matmul_precision("high")
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True


def resolve_device(device: str | torch.device | None = "auto", *, min_free_gb: float = 4.0) -> torch.device:
    """Resolve a device spec (including ``auto``) and verify its accelerator runtime is available."""
    if device is None or str(device) == "auto":
        chosen = torch.device(auto_device(min_free_gb=min_free_gb))
        if chosen.type == "cuda":
            _configure_cuda_fast_math()
        return chosen
    if isinstance(device, torch.device):
        spec = str(device)
    else:
        spec = str(device)
    backend = detect_backend(spec)
    if backend == "cuda":
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA is unavailable; select cpu, tpu, or use a CUDA-enabled PyTorch runtime")
        _configure_cuda_fast_math()
    if backend == "tpu" and not tpu_available():
        raise RuntimeError("TPU is unavailable; use a native TorchTPU runtime or select cpu or cuda")
    return torch.device(spec)


def autocast_context(device: str | torch.device, *, bf16: bool = True) -> AbstractContextManager[None]:
    """Enable BF16 autocast on supported accelerator devices (CUDA / native TorchTPU) when requested."""
    dev = torch.device(device) if isinstance(device, str) else device
    if bf16:
        if dev.type == "cuda" and torch.cuda.is_available():
            with torch.cuda.device(dev):
                if torch.cuda.is_bf16_supported():
                    return torch.autocast("cuda", dtype=torch.bfloat16)
        elif dev.type == "tpu":
            return torch.autocast("tpu", dtype=torch.bfloat16)
    return nullcontext()


def autocast_disabled(device: str | torch.device) -> AbstractContextManager[None]:
    """Temporarily disable autocast for the active device."""
    dev = torch.device(device) if isinstance(device, str) else device
    return torch.autocast(dev.type, enabled=False)


def synchronize_device(device: str | torch.device | None = None) -> None:
    """Wait for accelerator work to finish on CUDA or native TorchTPU; no-op on CPU."""
    if device is None:
        if torch.cuda.is_available():
            torch.cuda.synchronize()
        elif tpu_available() and hasattr(torch, "accelerator"):
            torch.accelerator.synchronize()
        return
    dev = torch.device(device) if isinstance(device, str) else device
    if dev.type == "cuda" and torch.cuda.is_available():
        torch.cuda.synchronize(dev)
    elif dev.type == "tpu" and hasattr(torch, "accelerator"):
        torch.accelerator.synchronize()


def empty_cache(device: str | torch.device | None = None) -> None:
    """Release cached allocator blocks on CUDA; safe no-op on TPU and CPU."""
    if device is None:
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        return
    dev = torch.device(device) if isinstance(device, str) else device
    if dev.type == "cuda" and torch.cuda.is_available():
        torch.cuda.empty_cache()


def reset_peak_memory_stats(device: str | torch.device | None = None) -> None:
    """Reset peak accelerator memory statistics on CUDA; safe no-op on TPU and CPU."""
    if device is None:
        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
        return
    dev = torch.device(device) if isinstance(device, str) else device
    if dev.type == "cuda" and torch.cuda.is_available():
        torch.cuda.reset_peak_memory_stats(dev)


def peak_memory_allocated_gib(device: str | torch.device | None = None) -> float:
    """Peak allocated memory in GiB on CUDA; ``0.0`` on TPU and CPU."""
    dev = torch.device(device) if isinstance(device, str) else device
    if (dev is None or dev.type == "cuda") and torch.cuda.is_available():
        return torch.cuda.max_memory_allocated(dev) / 2**30
    return 0.0


def peak_memory_reserved_gib(device: str | torch.device | None = None) -> float:
    """Peak reserved memory in GiB on CUDA; ``0.0`` on TPU and CPU."""
    dev = torch.device(device) if isinstance(device, str) else device
    if (dev is None or dev.type == "cuda") and torch.cuda.is_available():
        return torch.cuda.max_memory_reserved(dev) / 2**30
    return 0.0


def memory_allocated_gib(device: str | torch.device | None = None) -> float:
    """Current allocated memory in GiB on CUDA; ``0.0`` on TPU and CPU."""
    dev = torch.device(device) if isinstance(device, str) else device
    if (dev is None or dev.type == "cuda") and torch.cuda.is_available():
        return torch.cuda.memory_allocated(dev) / 2**30
    return 0.0


def memory_reserved_gib(device: str | torch.device | None = None) -> float:
    """Current reserved memory in GiB on CUDA; ``0.0`` on TPU and CPU."""
    dev = torch.device(device) if isinstance(device, str) else device
    if (dev is None or dev.type == "cuda") and torch.cuda.is_available():
        return torch.cuda.memory_reserved(dev) / 2**30
    return 0.0


def free_memory_bytes(device: str | torch.device | None = None) -> int | None:
    """Free device bytes on CUDA, or ``None`` on backends without a direct query."""
    dev = torch.device(device) if isinstance(device, str) else device
    if (dev is None or dev.type == "cuda") and torch.cuda.is_available():
        free, _ = torch.cuda.mem_get_info(dev)
        return int(free)
    return None


def cap_cuda_memory(device: str, memory_gb: float | None) -> None:
    """Hold this process's CUDA allocations to ``memory_gb`` (the ledger's ``NATLANG_CUDA_MEMORY_GB``) on a CUDA device."""
    if memory_gb and str(device).startswith("cuda") and torch.cuda.is_available():
        total = torch.cuda.get_device_properties(0).total_memory
        torch.cuda.set_per_process_memory_fraction(min(1.0, memory_gb * 2**30 / total))


class DeferredMetricAccumulator:
    """Accumulate detached scalar tensors on device and flush once per step (zero mid-step XLA syncs)."""

    def __init__(self) -> None:
        self._totals: dict[str, tuple[Tensor, Tensor]] = {}
        self._device: torch.device | None = None

    def update(self, metrics: Mapping[str, Tensor], *, weight: float | Tensor = 1.0) -> None:
        """Add detached scalar tensors and optional scalar weight without transferring to host."""
        if not metrics:
            return
        device = self._device or next(iter(metrics.values())).device
        for name, value in metrics.items():
            if value.ndim != 0 or value.device != device or value.is_complex():
                raise ValueError(f"Metric {name!r} must be a real scalar tensor on {device}")
        if isinstance(weight, Tensor) and (
            weight.ndim != 0 or weight.device != device or weight.is_complex()
        ):
            raise ValueError("Weight must be a real scalar tensor on the metrics device")
        self._device = device
        for name, value in metrics.items():
            dtype = torch.promote_types(value.dtype, torch.float32)
            if isinstance(weight, Tensor):
                dtype = torch.promote_types(dtype, weight.dtype)
            scale = torch.as_tensor(weight, device=device, dtype=dtype).detach()
            contribution = value.detach().to(dtype) * scale
            if name in self._totals:
                total, count = self._totals[name]
                self._totals[name] = (total + contribution, count + scale)
            else:
                self._totals[name] = (contribution, scale.clone())

    def flush(self) -> dict[str, float]:
        """Transfer accumulated weighted means in a single host sync and reset."""
        if not self._totals:
            return {}
        totals, weights = zip(*self._totals.values(), strict=True)
        total, count = torch.stack(totals), torch.stack(weights)
        means = torch.where(count != 0, total / count, float("nan"))
        result = dict(zip(self._totals, means.tolist(), strict=True))
        self._totals.clear()
        self._device = None
        return result


__all__ = [
    "BackendKind",
    "DeferredMetricAccumulator",
    "auto_device",
    "autocast_context",
    "autocast_disabled",
    "cap_cuda_memory",
    "detect_backend",
    "empty_cache",
    "free_memory_bytes",
    "is_cuda_device",
    "is_tpu_device",
    "memory_allocated_gib",
    "memory_reserved_gib",
    "peak_memory_allocated_gib",
    "peak_memory_reserved_gib",
    "reset_peak_memory_stats",
    "resolve_device",
    "synchronize_device",
    "tpu_available",
]
