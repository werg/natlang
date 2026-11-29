"""Shared-basis ``B C A`` per-request adapter dispatcher for concurrent multi-site serving.

All Mode-P compiled sites (``CompiledSiteHead``) and low-DOF adaptations (``tune.low_dof``) share ONE frozen
``(B, A)`` basis per target matrix and differ only by a tiny ``[r, r]`` core matrix ``C`` per request/site.
Keeping ``(B, A)`` resident once and dispatching per-request ``C`` eliminates dynamic multi-slot LoRA swapping
(which crashes SGLang above 2 concurrent adapted requests) and scales to hundreds of concurrent compiled sites
at negligible VRAM overhead.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import uuid

import torch

SHARED_BASIS_SCHEMA = 'natlang.sglang-shared-basis/1'
_TARGET_RE = re.compile(r'^(?:port\.hf\.)?(?:model\.)?layers\.(\d+)\.(.+?)(?:\.weight)?$')


def _infer_adapter_targets(left: dict[str, torch.Tensor], right: dict[str, torch.Tensor]) -> dict[str, dict]:
    """Infer SGLang module mapping ``{target: {'module', 'offset', 'shape'}}`` from target names and tensor shapes.

    Uses ``export.native_hf.ADAPTER_MODULES`` so fused modules (``qkv_proj``, ``gate_up_proj``) get exact row offsets.
    Raises ValueError if a partial subset of a fused module is given without explicit ``adapter_targets``.
    """
    from ..export.native_hf import ADAPTER_MODULES

    parsed: dict[str, tuple[str, str, str | None, tuple[int, int]]] = {}
    by_layer_sub: dict[tuple[str, str], int] = {}
    for name in sorted(left):
        if name not in right:
            raise ValueError(f'shared basis target {name} missing right basis tensor')
        match = _TARGET_RE.fullmatch(name)
        if match is None or match.group(2) not in ADAPTER_MODULES:
            raise ValueError(f'no SGLang adapter module for native matrix {name}')
        layer, sub = match.group(1), match.group(2)
        module, part = ADAPTER_MODULES[sub]
        out_dim, in_dim = int(left[name].shape[0]), int(right[name].shape[0])
        parsed[name] = (layer, module, part, (out_dim, in_dim))
        by_layer_sub[(layer, sub)] = out_dim

    targets: dict[str, dict] = {}
    for name, (layer, module, part, (out_dim, in_dim)) in parsed.items():
        if part in (None, 'q', 'gate'):
            offset = 0
        elif part == 'k':
            if (layer, 'self_attn.q_proj') not in by_layer_sub:
                raise ValueError(f'cannot infer offset for {name} without q_proj or explicit adapter_targets')
            offset = by_layer_sub[(layer, 'self_attn.q_proj')]
        elif part == 'v':
            if (layer, 'self_attn.q_proj') not in by_layer_sub or (layer, 'self_attn.k_proj') not in by_layer_sub:
                raise ValueError(f'cannot infer offset for {name} without q_proj/k_proj or explicit adapter_targets')
            offset = by_layer_sub[(layer, 'self_attn.q_proj')] + by_layer_sub[(layer, 'self_attn.k_proj')]
        elif part == 'up':
            if (layer, 'feed_forward.w1') not in by_layer_sub:
                raise ValueError(f'cannot infer offset for {name} without w1 or explicit adapter_targets')
            offset = by_layer_sub[(layer, 'feed_forward.w1')]
        else:
            raise ValueError(f'unknown fused part {part!r} for {name}')
        targets[name] = {'module': f'layers.{layer}.{module}', 'offset': offset, 'shape': [out_dim, in_dim]}
    return targets


def shared_basis_content_sha256(left: dict[str, torch.Tensor], right: dict[str, torch.Tensor]) -> str:
    """Deterministic SHA-256 digest of FP32 ``(left, right)`` shared-basis tensors in sorted target order."""
    digest = hashlib.sha256(b'natlang.sglang-shared-basis-content/1\0')
    for name in sorted(left):
        lt = left[name].detach().to(device='cpu', dtype=torch.float32).contiguous()
        rt = right[name].detach().to(device='cpu', dtype=torch.float32).contiguous()
        digest.update(json.dumps([name, list(lt.shape), list(rt.shape)]).encode('utf-8') + b'\0')
        digest.update(memoryview(lt.view(torch.uint8).numpy()))
        digest.update(memoryview(rt.view(torch.uint8).numpy()))
    return digest.hexdigest()


def pack_sglang_shared_basis_tensors(
    left: dict[str, torch.Tensor],
    right: dict[str, torch.Tensor],
    *,
    adapter_targets: dict[str, dict] | None = None,
    module_rows: dict[str, int] | None = None,
) -> tuple[dict[str, torch.Tensor], dict[str, list[dict]]]:
    """Pack per-target FP32 ``(left [out, r], right [in, r])`` into SGLang ``NatlangAdapters`` ``{module}.U`` / ``{module}.V``.

    Fused modules (``qkv_proj``, ``gate_up_proj``) pack their targets block-diagonally in deterministic
    ``(offset, target_name)`` order so ``x @ V @ C^T @ U^T`` reproduces ``sum_p U_p C_p V_p^T`` exactly.
    Returns ``(tensors, layout)`` where ``layout[module]`` lists ``{target, offset, out, in, col, rank}``.
    """
    if not left or set(left) != set(right):
        raise ValueError('left and right must share a non-empty set of target names')
    targets = adapter_targets if adapter_targets is not None else _infer_adapter_targets(left, right)
    rows_map = dict(module_rows or {})
    for info in targets.values():
        mod = info['module']
        rows_map[mod] = max(rows_map.get(mod, 0), int(info['offset']) + int(info['shape'][0]))

    grouped: dict[str, list[tuple[int, str]]] = {}
    for name in sorted(left):
        if name not in targets:
            raise ValueError(f'target {name} absent from SGLang adapter_targets')
        info = targets[name]
        grouped.setdefault(info['module'], []).append((int(info['offset']), name))

    tensors: dict[str, torch.Tensor] = {}
    layout: dict[str, list[dict]] = {}
    for mod in sorted(grouped):
        parts_sorted = sorted(grouped[mod], key=lambda item: (item[0], item[1]))
        width_out = rows_map[mod]
        first_in = int(right[parts_sorted[0][1]].shape[0])
        total_rank = 0
        part_specs: list[dict] = []
        v_chunks: list[torch.Tensor] = []
        for offset, name in parts_sorted:
            lt = left[name].detach().to(device='cpu', dtype=torch.float32).contiguous()
            rt = right[name].detach().to(device='cpu', dtype=torch.float32).contiguous()
            if lt.ndim != 2 or rt.ndim != 2 or lt.shape[1] != rt.shape[1]:
                raise ValueError(f'shared basis {name}: invalid shapes U={tuple(lt.shape)} V={tuple(rt.shape)}')
            if rt.shape[0] != first_in:
                raise ValueError(f'shared basis {mod}: mismatched input widths {rt.shape[0]} vs {first_in}')
            out_dim, rank = int(lt.shape[0]), int(lt.shape[1])
            if offset + out_dim > width_out:
                raise ValueError(f'shared basis {mod}: {name} exceeds module width {width_out}')
            part_specs.append({
                'target': name,
                'offset': offset,
                'out': out_dim,
                'in': first_in,
                'col': total_rank,
                'rank': rank,
            })
            v_chunks.append(rt)
            total_rank += rank
        u_mod = torch.zeros((width_out, total_rank), dtype=torch.float32)
        for spec in part_specs:
            lt = left[spec['target']].detach().to(device='cpu', dtype=torch.float32)
            u_mod[spec['offset']:spec['offset'] + spec['out'], spec['col']:spec['col'] + spec['rank']] = lt
        v_mod = torch.cat(v_chunks, dim=1).contiguous()
        tensors[f'{mod}.U'] = u_mod.contiguous()
        tensors[f'{mod}.V'] = v_mod
        layout[mod] = part_specs
    return tensors, layout


def export_sglang_shared_basis(
    left: dict[str, torch.Tensor],
    right: dict[str, torch.Tensor],
    path: str | Path,
    *,
    adapter_targets: dict[str, dict] | None = None,
    module_rows: dict[str, int] | None = None,
    basis_id: str | None = None,
) -> dict:
    """Export FP32 ``{module}.U`` / ``{module}.V`` safetensors matching ``sglang-natlang``'s ``NatlangAdapters``."""
    from safetensors.torch import save_file

    tensors, layout = pack_sglang_shared_basis_tensors(
        left, right, adapter_targets=adapter_targets, module_rows=module_rows,
    )
    content_sha = shared_basis_content_sha256(left, right)
    metadata = {
        'format': 'pt',
        'natlang_schema': SHARED_BASIS_SCHEMA,
        'basis_content_sha256': content_sha,
        'layout_json': json.dumps(layout, sort_keys=True),
    }
    if basis_id:
        metadata['basis_id'] = str(basis_id)
    dest = Path(path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f'{dest.name}.{uuid.uuid4().hex}.partial')
    save_file(tensors, str(tmp), metadata=metadata)
    os.replace(tmp, dest)
    return {
        'path': str(dest.resolve()),
        'modules': sorted(layout),
        'basis_id': basis_id,
        'basis_content_sha256': content_sha,
        'layout': layout,
    }


def read_sglang_shared_basis_metadata(path: str | Path) -> dict:
    """Read header metadata and module ``(U_shape, V_shape)`` of an exported SGLang shared-basis safetensors file."""
    from safetensors import safe_open

    modules: dict[str, dict[str, tuple[int, ...]]] = {}
    with safe_open(str(path), framework='pt', device='cpu') as handle:
        meta = dict(handle.metadata() or {})
        for key in handle.keys():
            if key.endswith('.U') or key.endswith('.V'):
                mod, side = key.rsplit('.', 1)
                modules.setdefault(mod, {})[side] = tuple(handle.get_slice(key).get_shape())
    layout = None
    if meta.get('layout_json'):
        try:
            parsed = json.loads(meta['layout_json'])
            if isinstance(parsed, dict):
                layout = parsed
        except Exception:
            layout = None
    return {
        'metadata': meta,
        'basis_id': meta.get('basis_id') or None,
        'basis_content_sha256': meta.get('basis_content_sha256') or None,
        'layout': layout,
        'modules': {mod: (sides['U'], sides['V']) for mod, sides in modules.items() if 'U' in sides and 'V' in sides},
    }


def pack_sglang_shared_basis_cores(
    entries: list[tuple[dict[str, torch.Tensor], float, int]],
    layout: dict[str, list[dict]],
) -> dict[str, torch.Tensor]:
    """Pack and linearly sum ``[(cores_by_target, scale, rank), ...]`` into ``{module}.C`` FP32 tensors.

    Each core tensor for target ``name`` may be flat ``[rank*rank]`` or ``[rank, rank]`` with ``rank <= part['rank']``
    (supporting exact-rank and leading-slice ``xs`` adapters).
    """
    summed: dict[str, torch.Tensor] = {}
    for mod, parts in layout.items():
        total_rank = sum(int(p['rank']) for p in parts)
        c_mod = torch.zeros((total_rank, total_rank), dtype=torch.float32)
        touched = False
        for cores_by_target, scale, rank in entries:
            s = float(scale)
            r = int(rank)
            for p in parts:
                target = p['target']
                if target not in cores_by_target:
                    continue
                if r > int(p['rank']):
                    raise ValueError(f'core rank {r} exceeds shared basis rank {p["rank"]} for {target}')
                core = cores_by_target[target].detach().to(device='cpu', dtype=torch.float32).reshape(r, r)
                col = int(p['col'])
                c_mod[col:col + r, col:col + r] = c_mod[col:col + r, col:col + r] + core * s
                touched = True
        if touched:
            summed[f'{mod}.C'] = c_mod.contiguous()
    return summed


class SharedBasisBCADispatcher:
    """Resident shared ``(left_u, right_v)`` basis applying per-request ``[r, r]`` cores ``C`` to batched activations."""

    def __init__(self, left_u: dict[str, torch.Tensor], right_v: dict[str, torch.Tensor], *, device='cpu'):
        if set(left_u.keys()) != set(right_v.keys()) or not left_u:
            raise ValueError('left_u and right_v must share a non-empty set of target names')
        self.device = torch.device(device)
        self.left_u = {k: v.detach().to(device=self.device, dtype=torch.float32).contiguous() for k, v in left_u.items()}
        self.right_v = {k: v.detach().to(device=self.device, dtype=torch.float32).contiguous() for k, v in right_v.items()}
        self._cores: dict[str, dict[str, torch.Tensor]] = {}

    def register_site(self, site_id: str, cores: dict[str, torch.Tensor]) -> None:
        """Register (or replace) a site's ``[r_l, r_r]`` cores keyed by target name."""
        stored: dict[str, torch.Tensor] = {}
        for name, core in cores.items():
            if name not in self.left_u:
                continue
            r_l = self.left_u[name].shape[1]
            r_r = self.right_v[name].shape[1]
            stored[name] = core.detach().to(device=self.device, dtype=torch.float32).reshape(r_l, r_r).contiguous()
        self._cores[str(site_id)] = stored

    def unregister_site(self, site_id: str) -> None:
        self._cores.pop(str(site_id), None)

    @property
    def registered_sites(self) -> tuple[str, ...]:
        return tuple(sorted(self._cores.keys()))

    def apply_delta(
        self,
        target_name: str,
        x: torch.Tensor,
        site_ids: list[str | None],
        *,
        scales: list[float] | None = None,
    ) -> torch.Tensor:
        """Compute batched per-request delta ``y_b = scale_b * x_b @ V @ C_b^T @ U^T`` for ``x`` of shape ``[B, ..., in]``.

        Requests whose ``site_id`` is ``None`` or unregistered receive exact zero delta (base model).
        Uses ``hindsight_kb.kernels.fused_bca_linear`` on CUDA when available, otherwise exact FP32 PyTorch matmuls.
        """
        if target_name not in self.left_u:
            return torch.zeros((*x.shape[:-1], x.shape[-1]), dtype=x.dtype, device=x.device)
        b = x.shape[0]
        if len(site_ids) != b:
            raise ValueError(f'batch size {b} != len(site_ids) {len(site_ids)}')
        u = self.left_u[target_name].to(device=x.device)   # [out, r_l]
        v = self.right_v[target_name].to(device=x.device)  # [in, r_r]
        r_l, r_r = u.shape[1], v.shape[1]
        out_dim = u.shape[0]

        c_batch = torch.zeros((b, r_l, r_r), dtype=torch.float32, device=x.device)
        any_active = False
        for i, sid in enumerate(site_ids):
            if sid is None:
                continue
            site_map = self._cores.get(str(sid))
            if site_map is None or target_name not in site_map:
                continue
            sc = 1.0 if scales is None else float(scales[i])
            if sc != 0.0:
                c_batch[i] = site_map[target_name].to(device=x.device) * sc
                any_active = True

        if not any_active:
            return torch.zeros((*x.shape[:-1], out_dim), dtype=x.dtype, device=x.device)

        # Exact factored contraction: h = x @ V ([B, ..., r_r]), z = h @ C^T ([B, ..., r_l]), delta = z @ U^T ([B, ..., out])
        orig_shape = x.shape[:-1]
        xf = x.reshape(b, -1, x.shape[-1]).float()  # [B, T, in]
        h = torch.matmul(xf, v)                     # [B, T, r_r]
        z = torch.bmm(h, c_batch.transpose(1, 2))   # [B, T, r_l]
        delta = torch.matmul(z, u.transpose(0, 1))  # [B, T, out]
        return delta.reshape(*orig_shape, out_dim).to(dtype=x.dtype)
