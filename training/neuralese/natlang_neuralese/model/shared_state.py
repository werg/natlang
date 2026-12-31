"""Layer-major Neuralese graphs: native state aliases, never latent recurrence.

Physical token rows execute once per layer. Logical KV slots alias physical rows
and apply RoPE at the consumer position. LFM convolution uses a bounded gather
of the same layer's gated inputs. Source private context is never imported.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
import os
import torch
from torch import nn
import torch.nn.functional as F


from .native_graph_plan import ImportSpan, Invocation, GraphPlan, compile_graph
from .native_gated_delta import PAYLOAD_FIELDS, payload_widths
from .attention_probe import observe_attention


class _LazyHitCount:
    """Device-resident hit counter that avoids per-step CUDA ``.item()`` stalls until read on host."""

    __slots__ = ("tensor", "_cached")

    def __init__(self, tensor: torch.Tensor) -> None:
        self.tensor = tensor.detach().reshape(())
        self._cached: int | None = None

    def _resolve(self) -> int:
        if self._cached is None:
            self._cached = int(self.tensor.item())
        return self._cached

    def __int__(self) -> int:
        return self._resolve()

    def __index__(self) -> int:
        return self._resolve()

    def __bool__(self) -> bool:
        return self._resolve() != 0

    def __eq__(self, other: object) -> bool:
        if isinstance(other, _LazyHitCount):
            return self._resolve() == other._resolve()
        if isinstance(other, (int, float)):
            return self._resolve() == other
        return NotImplemented

    def __lt__(self, other: object) -> bool:
        if isinstance(other, _LazyHitCount):
            return self._resolve() < other._resolve()
        if isinstance(other, (int, float)):
            return self._resolve() < other
        return NotImplemented

    def __le__(self, other: object) -> bool:
        if isinstance(other, _LazyHitCount):
            return self._resolve() <= other._resolve()
        if isinstance(other, (int, float)):
            return self._resolve() <= other
        return NotImplemented

    def __gt__(self, other: object) -> bool:
        if isinstance(other, _LazyHitCount):
            return self._resolve() > other._resolve()
        if isinstance(other, (int, float)):
            return self._resolve() > other
        return NotImplemented

    def __ge__(self, other: object) -> bool:
        if isinstance(other, _LazyHitCount):
            return self._resolve() >= other._resolve()
        if isinstance(other, (int, float)):
            return self._resolve() >= other
        return NotImplemented

    def __add__(self, other: object) -> int:
        if isinstance(other, _LazyHitCount):
            return self._resolve() + other._resolve()
        if isinstance(other, int):
            return self._resolve() + other
        return NotImplemented

    def __radd__(self, other: object) -> int:
        if isinstance(other, int):
            return other + self._resolve()
        return NotImplemented

    def __repr__(self) -> str:
        return str(self._resolve())


def _is_gated_delta(port, layer_index):
    layer_types = getattr(port, 'layer_types', ())
    return layer_index < len(layer_types) and layer_types[layer_index] == 'linear_attention'


class LowRankTokenEmbedding(nn.Module):
    """Identity-initialized low-rank residual within token embedding space."""
    def __init__(self, width: int, rank: int, *, device=None, dtype=None):
        super().__init__()
        if not 0 < rank <= width:
            raise ValueError('embedding rank must be positive and no greater than width')
        self.down = nn.Linear(width, rank, bias=False, device=device, dtype=dtype)
        self.up = nn.Linear(rank, width, bias=False, device=device, dtype=dtype)
        nn.init.zeros_(self.up.weight)

    def forward(self, embeddings, producing):
        update = _linear(self.up, _linear(self.down, embeddings.to(self.down.weight.dtype)))
        return embeddings + (update * producing[..., None].to(update.dtype)).to(embeddings.dtype)


_ROTARY_QUERY_CHUNK = 16384


def _known_rotary_port(port):
    # Do not assume an arbitrary custom port ignores the dummy input's shape
    # or implements the same pair arithmetic.
    from .lfm2_port import PortBackbone
    from .hf_port import QwenPortBackbone
    from .lfm3_port import Lfm3PortBackbone
    cls = type(port)
    if cls not in (PortBackbone, QwenPortBackbone, Lfm3PortBackbone):
        return False
    if getattr(getattr(port, '_rope', None), '__func__', None) is not cls._rope:
        return False
    apply = getattr(cls, '_apply_rope', None)
    return apply is None or getattr(getattr(port, '_apply_rope', None), '__func__', None) is apply


def _rotate(port, tensor, positions, layer):
    """Apply one model's exact rotary arithmetic without a discarded second output."""
    if not _known_rotary_port(port):
        return _rotate_pair(port, tensor, tensor, positions, layer)[0]
    cos, sin = _rotary_tables(port, tensor, positions)
    architecture = getattr(port.config, 'model_type', None)
    if architecture == 'lfm3':
        kind = port.layer_types[layer]
        cos, sin = cos[kind], sin[kind]
    # Tables are computed once for the complete position set: dynamic RoPE
    # scaling must not depend on individual execution chunks.
    chunks = []
    for start in range(0, tensor.shape[2], _ROTARY_QUERY_CHUNK):
        stop = min(start + _ROTARY_QUERY_CHUNK, tensor.shape[2])
        value = tensor[:, :, start:stop]
        c, s = cos[:, start:stop].unsqueeze(1), sin[:, start:stop].unsqueeze(1)
        if architecture == 'lfm3':
            c, s = c.float(), s.float()
            half = value.shape[-1] // 2
            # Keep the reference's two separate casts: sharing one cast
            # changes BF16 backward accumulation even when forward is equal.
            rotated_input = value.float()
            result = ((value.float() * c) +
                      (torch.cat((-rotated_input[..., half:], rotated_input[..., :half]), dim=-1) * s)).to(value.dtype)
        elif architecture == 'qwen3_5':
            rotary_dim = c.shape[-1]
            rotary, remainder = value[..., :rotary_dim], value[..., rotary_dim:]
            half = rotary.shape[-1] // 2
            result = torch.cat((rotary * c + torch.cat((-rotary[..., half:], rotary[..., :half]), dim=-1) * s,
                                remainder), dim=-1)
        else:
            half = value.shape[-1] // 2
            result = (value * c) + (torch.cat((-value[..., half:], value[..., :half]), dim=-1) * s)
        chunks.append(result)
    # Preserve empty input behavior without constructing an invalid cat.
    return torch.cat(chunks, dim=2) if chunks else tensor.clone()


def _rotary_tables(port, query, positions):
    """The port's model-wide tables depend on positions, device and dtype."""
    # LFM2/LFM3/Qwen3/Qwen3.5 rotary tables inspect only dtype/device of x;
    # their frequencies and positions do not depend on its shape or contents.
    dummy = query.new_empty(1) if _known_rotary_port(port) else query.new_empty(1, len(positions), port.embedding_weight.shape[1])
    return port._rope(dummy, positions[None])


def _rotate_pair(port, query, key, positions, layer, *, tables=None):
    """Rotate new cached query/key rows once at their shared logical positions."""
    cos, sin = _rotary_tables(port, query, positions) if tables is None else tables
    if hasattr(port, '_apply_rope'):
        return port._apply_rope(layer, query, key, cos, sin)
    from transformers.models.lfm2.modeling_lfm2 import apply_rotary_pos_emb
    return apply_rotary_pos_emb(query, key, cos, sin)


def _layer_inputs(port, layer, h, attention):
    x = port._operator_norm(layer, h)
    if not attention:
        b, c, xx = _linear(layer.conv.in_proj, x).chunk(3, dim=-1)
        from .shared_execution import convolution_state_dtype
        return (b * xx).float().to(convolution_state_dtype(port)), c
    attn = layer.self_attn
    batch, steps, _ = x.shape
    hd = attn.head_dim
    norm_q = getattr(attn, 'q_norm', None) or attn.q_layernorm
    norm_k = getattr(attn, 'k_norm', None) or attn.k_layernorm
    # The backbone's declared output gate (Qwen3.5 per element in q_proj, LFM3 per head from the same input).
    from .lfm2_port import attention_query
    q_projection, gate = attention_query(port, attn, x, _linear)
    q = norm_q(q_projection).transpose(1, 2)
    k = norm_k(_linear(attn.k_proj, x).view(batch, steps, -1, hd)).transpose(1, 2)
    v = _linear(attn.v_proj, x).view(batch, steps, -1, hd).transpose(1, 2)
    return (q, k.float(), v.float(), gate) if gate is not None else (q, k.float(), v.float())


def _project_rms_ball_async(x: torch.Tensor, *, max_rms: float = 1.0) -> torch.Tensor:
    xf = x.float()
    rms = xf.pow(2).mean(dim=-1, keepdim=True).add(1e-12).sqrt()
    scale = (float(max_rms) / rms).clamp(max=1.0)
    return (xf * scale).to(x.dtype)


def _apply_ffn_hyperlora_factor_async(
    hl,
    x: torch.Tensor,
    z: torch.Tensor,
    mod_a: torch.Tensor,
    mod_b: torch.Tensor,
    proj_a: nn.Linear,
    proj_b: nn.Linear,
    gate: torch.Tensor,
) -> torch.Tensor:
    """Zero-sync GPU-async equivalent of PositionMemoryFFNHyperLoRA._apply_factor (no .item()/bool syncs)."""
    w_dtype = proj_a.weight.dtype
    z_w = z.to(w_dtype)
    v_a = _project_rms_ball_async(z_w.unsqueeze(-2) * mod_a.to(w_dtype), max_rms=1.0)
    v_b = _project_rms_ball_async(z_w.unsqueeze(-2) * mod_b.to(w_dtype), max_rms=1.0)
    h_a = F.linear(x.to(w_dtype), proj_a.weight.t())
    inv_sqrt_d = x.shape[-1] ** -0.5
    inv_sqrt_r = hl.rank ** -0.5
    alpha = (h_a.unsqueeze(-2) * v_a).sum(dim=-1) * inv_sqrt_d
    s = (alpha.unsqueeze(-1) * v_b).sum(dim=-2) * inv_sqrt_r
    raw_delta = proj_b(s.to(proj_b.weight.dtype))
    eff_gate = hl.effective_gate(gate)
    delta = (raw_delta.float() * eff_gate).to(x.dtype)
    hl._last_norm_tensor = delta.detach().float().norm(dim=-1).mean()
    return delta


def _ffn_with_position_memory(port, layer, h, *, layer_index, reader, retrieved, ffn_z):
    """Run layer FFN with PositionMemoryFFNHyperLoRA deltas, honoring chunking and sandwich norm."""
    chunk_tokens = int(getattr(port, 'ffn_chunk_tokens', 0) or 0)
    sandwich = bool(getattr(port, 'sandwich_norm', False) or getattr(layer, 'use_sandwich_norm', False))
    ff = getattr(layer, 'feed_forward', None) or getattr(layer, 'mlp', None)
    w1 = getattr(ff, 'w1', None) or getattr(ff, 'gate_proj')
    w3 = getattr(ff, 'w3', None) or getattr(ff, 'up_proj')
    w2 = getattr(ff, 'w2', None) or getattr(ff, 'down_proj')
    hl = getattr(reader, 'ffn_hyperlora', None)
    use_async_hl = hl is not None and getattr(reader, '_telemetry', None) is None and int(layer_index) in getattr(hl, '_layer_to_slot', {})

    def _part(h_part, r_part, z_part):
        u = layer.ffn_norm(h_part)
        if use_async_hl:
            slot = hl._layer_to_slot[int(layer_index)]
            z_ctx = hl.encode_context(r_part) if z_part is None else z_part
            up_delta = _apply_ffn_hyperlora_factor_async(
                hl, u, z_ctx,
                hl.rank_mod_up_a[slot], hl.rank_mod_up_b[slot],
                hl.up_a_projs[slot], hl.up_b_projs[slot],
                hl.ffn_gate_up[slot],
            )
            up = _linear(w3, u) + up_delta
            gated = F.silu(_linear(w1, u)) * up
            dn_delta = _apply_ffn_hyperlora_factor_async(
                hl, gated, z_ctx,
                hl.rank_mod_down_a[slot], hl.rank_mod_down_b[slot],
                hl.down_a_projs[slot], hl.down_b_projs[slot],
                hl.ffn_gate_down[slot],
            )
            ff_out = _linear(w2, gated) + dn_delta
        else:
            up = _linear(w3, u) + reader.apply_ffn_up(layer_index, u, r_part, z=z_part)
            gated = F.silu(_linear(w1, u)) * up
            ff_out = _linear(w2, gated) + reader.apply_ffn_down(layer_index, gated, r_part, z=z_part)
        if sandwich:
            ff_out = layer.post_ffn_norm(ff_out)
        return h_part + ff_out

    if chunk_tokens > 0 and h.shape[1] > chunk_tokens:
        chunks = []
        for start in range(0, h.shape[1], chunk_tokens):
            end = min(start + chunk_tokens, h.shape[1])
            chunks.append(
                _part(
                    h[:, start:end],
                    retrieved[:, start:end],
                    ffn_z[:, start:end] if ffn_z is not None else None,
                )
            )
        return torch.cat(chunks, dim=1)
    return _part(h, retrieved, ffn_z)


def _finish(port, layer, h, out, attention, *, layer_index=None, position_reader=None, retrieved=None, ffn_z=None):
    if attention:
        projection = getattr(layer.self_attn, 'o_proj', None) or layer.self_attn.out_proj
        h = port._operator_residual(layer, h, _linear(projection, out.transpose(1, 2).reshape(h.shape[0], h.shape[1], -1)))
    else:
        h = port._operator_residual(layer, h, _linear(layer.conv.out_proj, out))
    if (
        position_reader is not None
        and retrieved is not None
        and layer_index is not None
        and position_reader.has_ffn_layer(layer_index)
    ):
        return _ffn_with_position_memory(
            port, layer, h, layer_index=layer_index, reader=position_reader, retrieved=retrieved, ffn_z=ffn_z
        )
    if hasattr(port, '_feed_forward'):
        return port._feed_forward(layer, h)
    from .lfm2_port import feed_forward_residual
    return feed_forward_residual(layer, h, getattr(port, 'ffn_chunk_tokens', 0))


def _finish_delta(port, layer, h, out):
    h = h + out
    if hasattr(port, '_feed_forward'):
        return port._feed_forward(layer, h)
    from .lfm2_port import feed_forward_residual
    return feed_forward_residual(layer, h, getattr(port, 'ffn_chunk_tokens', 0))



def _gate_heads(port, out, gate, head_dim):
    """Attention heads [B, H, T, hd] times the declared output gate, in the same head layout."""
    if gate is None:
        return out
    from .lfm2_port import gate_attention_output
    batch, _, steps, _ = out.shape
    flat = gate_attention_output(port, out.transpose(1, 2).reshape(batch, steps, -1), gate, head_dim)
    return flat.view(batch, steps, -1, head_dim).transpose(1, 2)


def _actor_layer_inputs(bank,groups,port,layer,h,attention):
    if bank is None:
        return _layer_inputs(port,layer,h,attention)
    merged=None
    for name,rows,subset,_invocation_index in groups:
        from .native_gradient_partitions import gradient_partitions
        with gradient_partitions(subset):
            values=bank.execute(name,lambda:_layer_inputs(port,layer,h.index_select(1,rows),attention))
        dims = [2 if attention and value.ndim == 4 else 1 for value in values]
        if merged is None:
            merged=[value.new_zeros((*value.shape[:dim],h.shape[1],*value.shape[dim+1:])) for value,dim in zip(values,dims)]
        merged=[target.index_copy(dim,rows,value) for target,value,dim in zip(merged,values,dims)]
    return tuple(merged)


def _actor_finish(bank,groups,port,layer,h,out,attention,*,layer_index=None):
    from .native_gradient_partitions import GradientPartitions, active_gradient_partitions, gradient_partitions
    parent=active_gradient_partitions()
    if bank is None:
        if parent is not None and parent.invocation_namespace is not None and layer_index is not None:
            with gradient_partitions(GradientPartitions(
                    parent.lengths, invocation_namespace=parent.invocation_namespace+(layer_index,))):
                return _finish(port,layer,h,out,attention)
        return _finish(port,layer,h,out,attention)
    result=torch.zeros_like(h)
    for name,rows,subset,invocation_index in groups:
        if parent is not None and parent.invocation_namespace is not None and layer_index is not None:
            subset=GradientPartitions((rows.numel(),), invocation_index=invocation_index,
                invocation_namespace=parent.invocation_namespace+(layer_index,))
        with gradient_partitions(subset):
            value=bank.execute(name,lambda:_finish(port,layer,h.index_select(1,rows),out.index_select(2 if attention else 1,rows),attention))
        result=result.index_copy(1,rows,value)
    return result


def _actor_delta_inputs(bank,groups,port,layer,h):
    from .native_gated_delta import project_inputs
    if bank is None:
        return project_inputs(layer.linear_attn, layer.input_layernorm(h), _linear)
    from .native_gradient_partitions import gradient_partitions
    merged=None
    for name,rows,subset,_invocation_index in groups:
        with gradient_partitions(subset):
            value=bank.execute(name,lambda:project_inputs(layer.linear_attn,
                layer.input_layernorm(h.index_select(1,rows)),_linear))
        if merged is None:
            merged=[part.new_zeros((part.shape[0],h.shape[1],part.shape[-1])) for part in value]
        merged=[target.index_copy(1,rows,part) for target,part in zip(merged,value)]
    return tuple(merged)


def _actor_delta_replay(bank, name, invocation_index, sequence_length, output_length, layer_index, callback):
    from .native_gradient_partitions import (GradientPartitions, active_gradient_partitions,
                                              gradient_partitions)
    parent = active_gradient_partitions()
    namespace = (() if parent is None or parent.invocation_namespace is None
                 else parent.invocation_namespace) + (layer_index,)
    subset = GradientPartitions((sequence_length,), invocation_index=invocation_index,
                                invocation_namespace=namespace)
    output_subset = GradientPartitions((output_length,), invocation_index=invocation_index,
                                       invocation_namespace=namespace)
    with gradient_partitions(subset):
        execute = lambda: callback(output_subset)
        return execute() if bank is None else bank.execute(name, execute)


def _actor_finish_delta(bank,groups,port,layer,h,out,*,layer_index=None):
    from .native_gradient_partitions import GradientPartitions, active_gradient_partitions, gradient_partitions
    parent=active_gradient_partitions()
    if bank is None:
        if parent is not None and parent.invocation_namespace is not None and layer_index is not None:
            with gradient_partitions(GradientPartitions(parent.lengths,
                    invocation_namespace=parent.invocation_namespace+(layer_index,))):
                return _finish_delta(port,layer,h,out)
        return _finish_delta(port,layer,h,out)
    result=torch.zeros_like(h)
    for name,rows,subset,invocation_index in groups:
        if parent is not None and parent.invocation_namespace is not None and layer_index is not None:
            subset=GradientPartitions((rows.numel(),), invocation_index=invocation_index,
                invocation_namespace=parent.invocation_namespace+(layer_index,))
        with gradient_partitions(subset):
            value=bank.execute(name,lambda:_finish_delta(port,layer,
                h.index_select(1,rows),out.index_select(1,rows)))
        result=result.index_copy(1,rows,value)
    return result

def _convolution_index(plan, width, rows, device):
    predecessor = []
    for row in rows:
        history = plan.history(row, width)
        predecessor.append([-1] * max(0, width-len(history)) + list(history))
    return torch.tensor(predecessor, device=device)


_BOUNDED_CONVOLUTION_MIN_ROWS = 16384


def _convolve(layer, gated, c, plan, rows, *, index=None, noise=None):
    from ..common.native_higher_order import active_reference_arithmetic
    if (torch.is_grad_enabled() and gated.dtype in (torch.float64, torch.float32, torch.float16, torch.bfloat16)
            and c.shape[1] >= _BOUNDED_CONVOLUTION_MIN_ROWS
            and active_reference_arithmetic() is None):
        complete = isinstance(rows, range) and rows == range(plan.token_count)
        if not complete:
            rows = tuple(rows)
            if (any(type(row) is not int or not 0 <= row < plan.token_count for row in rows)
                    or any(a >= b for a, b in zip(rows, rows[1:]))):
                raise ValueError('convolution rows must be unique physical rows in graph order')
        width = layer.conv.conv.weight.shape[-1]
        if index is None:
            index = _convolution_index(plan, width, rows, gated.device)
        stop = None
        if isinstance(index, tuple):
            index, stop = index
        elif plan.slot_stops:
            stop = _convolution_stops(plan, width, rows, gated.device)
        if noise is not None and not complete:
            raise ValueError('the import channel applies to the complete graph convolution')
        if complete:
            lengths = [len(node.token_ids) for node in plan.invocations if node.token_ids]
        else:
            lengths = []
            previous = None
            for row in rows:
                invocation = plan.node_ids[row]
                if invocation != previous:
                    lengths.append(0)
                    previous = invocation
                lengths[-1] += 1
        from .bounded_finite_convolution import bounded_finite_convolution
        return bounded_finite_convolution(layer, gated, c, plan, rows, index, stop, lengths, noise)
    return _convolve_eager(layer, gated, c, plan, rows, index=index, noise=noise)


def _convolve_eager(layer, gated, c, plan, rows, *, index=None, noise=None):
    complete=isinstance(rows,range) and rows==range(plan.token_count)
    if not complete:rows=tuple(rows)
    if not complete and (any(type(row) is not int or not 0<=row<plan.token_count for row in rows) or any(a>=b for a,b in zip(rows,rows[1:]))):
        raise ValueError('convolution rows must be unique physical rows in graph order')
    kernel = layer.conv.conv
    if index is None:
        index = _convolution_index(plan, kernel.weight.shape[-1], rows, gated.device)
    stop_mask=None
    if isinstance(index,tuple):index,stop_mask=index
    elif plan.slot_stops:
        stop_mask=_convolution_stops(plan,kernel.weight.shape[-1],rows,gated.device)
    padded = torch.cat([gated, gated.new_zeros(1, 1, gated.shape[-1])], dim=1)
    from .native_weight_carrier import _FINITE_CONV_INFERENCE_QUERY_CHUNK as block
    if not torch.is_grad_enabled() and padded.dtype!=torch.float64 and index.shape[0]>block:
        # Inference gathers [B, block, W, C] histories at a time instead of the K-fold whole graph; each block is the
        # row block stored_finite_convolution reduces anyway, so every output row is the same expression.
        if noise is not None and not complete:
            raise ValueError('the import channel applies to the complete graph convolution')
        pieces=[]
        for start in range(0,index.shape[0],block):
            stop=min(start+block,index.shape[0])
            part=padded[:,index[start:stop]]
            if stop_mask is not None:part=torch.where(stop_mask[None,start:stop,:,None],part.detach(),part)
            if noise is not None:part=part+noise[None,start:stop].to(part.dtype)
            pieces.append(_finite_convolution(kernel,part,c[:,start:stop]))
        return torch.cat(pieces,dim=1)
    if padded.dtype==torch.float64:
        from .state_gather import gather_convolution_state
        gathered=gather_convolution_state(padded,index)
    else:
        # The cached oracle gathers one invocation at a time. A single flattened
        # scatter changes the order of repeated-source cotangent accumulation,
        # including for FP32 histories whose gradient later reaches BF16 gates.
        # Keep the layer-major forward while retaining the same invocation
        # boundaries and reverse-order autograd accumulation as the cache.
        lengths=[]
        if gated.dtype in (torch.bfloat16,torch.float32):
            if complete:lengths=[len(node.token_ids) for node in plan.invocations if node.token_ids]
            else:
                previous=None
                for row in rows:
                    invocation=plan.node_ids[row]
                    if invocation!=previous:lengths.append(0);previous=invocation
                    lengths[-1]+=1
        if len(lengths)>1:
            gathered=torch.cat([padded[:, part] for part in index.split(lengths,dim=0)],dim=1)
        else:
            gathered = padded[:, index]  # B,Q,W,C; -1 selects the explicit zero row
    if stop_mask is not None:gathered=torch.where(stop_mask[None,:,:,None],gathered.detach(),gathered)
    if noise is not None:
        if not complete:
            raise ValueError('the import channel applies to the complete graph convolution')
        gathered = gathered + noise[None].to(gathered.dtype)
    return _finite_convolution(kernel, gathered, c)


def _convolution_stops(plan,width,rows,device):
    masks=[]
    for row in rows:
        flags=plan.history_stops(row,width)
        masks.append([False]*max(0,width-len(flags))+list(flags))
    return torch.tensor(masks,device=device,dtype=torch.bool)


def _finite_convolution(kernel, histories, c):
    # Histories [B,Q,W,C]. One explicit FP32 reduction per channel avoids
    # graph/cached cuDNN summation differences crossing tensor-core rounding
    # boundaries in the following linear layers. In an explicit native
    # cotangent scope the same forward is wrapped so all invocation contributions
    # reach the original low-precision convolution parameter before rounding.
    from .native_weight_carrier import stored_finite_convolution
    return stored_finite_convolution(histories, kernel.weight, kernel.bias, c)


def _plain_compiled(function):
    """``function`` compiled (Inductor, dynamic shapes) while a plain training update runs; unchanged otherwise.

    Plain training arithmetic (model/native_weight_carrier.py) fuses the norms, gates, SiLU products, residuals and
    the finite-convolution gather of each layer: 1.19x per LFM3 update at an unchanged FP32-reference gradient
    (plans/neuralese/LFM3_THROUGHPUT_20261028.md). Exact carrier scopes, inference and reference arithmetic keep the
    eager function, and so does CPU execution. ``NATLANG_NATIVE_COMPILE=0`` opts out.
    """
    import functools
    import os
    compiled = []

    @functools.wraps(function)
    def run(*args, **kwargs):
        from .native_weight_carrier import plain_training_active
        owner = args[0] if args else None
        canonical = (getattr(owner, 'native_shared_execution', 'source-v1') == 'ffn-stable-v1'
                     or getattr(owner, '_native_canonical_pointwise', False))
        if (canonical or not plain_training_active() or os.environ.get('NATLANG_NATIVE_COMPILE', '1') == '0'
                or not any(isinstance(value, torch.Tensor) and value.is_cuda for value in args)):
            return function(*args, **kwargs)
        if not compiled:
            # One graph per layer kind, precision pass and per-layer module guards (QAT reads each module's pass
            # operands): the default limit of 8 sent later layers back to eager under QAT.
            import torch._dynamo.config as dynamo_config
            for name in ('recompile_limit', 'cache_size_limit'):
                if getattr(dynamo_config, name, 0) < 256:
                    setattr(dynamo_config, name, 256)
            # Default Inductor numerics: QAT activation codecs may round a division tie differently from the eager
            # rule, as the deploy kernels do (approximate reciprocals, train/qformats.py); eager-numerics emulation
            # cost 1.2x per NVFP4 pass. Weights keep exact eager numerics (maple/ternary._ramped_weight).
            compiled.append(torch.compile(function, dynamic=True))
        return compiled[0](*args, **kwargs)
    return run


_layer_inputs = _plain_compiled(_layer_inputs)
_finish = _plain_compiled(_finish)
_finite_convolution = _plain_compiled(_finite_convolution)


def _fp32_kv_cotangents(port, tensor):
    if tensor.dtype == torch.bfloat16:
        from .native_adapters import native_fp32_state_cotangents
        return native_fp32_state_cotangents(port)
    return False


def forward_graph(port, plan: GraphPlan, adapter: LowRankTokenEmbedding | None = None, *, embeddings=None, external_blocks=None, external_identity=None, retain_states=True):
    """One layer-major graph traversal with immutable reduction provenance."""
    from .native_gradient_partitions import GradientPartitions, gradient_partitions, new_gradient_namespace, bound_primal_rows
    partitions = GradientPartitions(tuple(len(node.token_ids) for node in plan.invocations),
        invocation_namespace=new_gradient_namespace(), primal_rows=bound_primal_rows(plan))
    with gradient_partitions(partitions):
        return _forward_graph(port, plan, adapter, embeddings=embeddings,
            external_blocks=external_blocks, external_identity=external_identity, retain_states=retain_states)


def _forward_graph(port, plan: GraphPlan, adapter: LowRankTokenEmbedding | None = None, *, embeddings=None, external_blocks=None, external_identity=None, retain_states=True):
    """Single layer-major DAG pass. No source trajectory is rerun per import."""
    device = port.embedding_weight.device
    ids = plan.tensor([t for n in plan.invocations for t in n.token_ids], device)
    h = port.embed(ids[None]) if embeddings is None else embeddings
    if h.shape[:2] != (1, plan.token_count):
        raise ValueError('graph embeddings must contain exactly its unique physical tokens')
    if adapter is not None:
        h = adapter(h, plan.tensor(plan.producing, device, torch.bool)[None])
    slots = plan.tensor(plan.slot_sources, device)
    stopped_slots=plan.tensor(plan.slot_stops,device,torch.bool)[None,None,:,None] if plan.slot_stops else None
    key_positions = plan.tensor(plan.slot_positions, device)
    query_positions = plan.tensor(plan.own_positions, device)
    external = _external_layers(port, plan, external_blocks, external_identity)
    from .import_channel import active_channel, PlannedChannel
    channel = active_channel()
    channel = PlannedChannel(channel, plan, device) if channel is not None else None
    channel_kl = None
    from .native_actor_graph import invocation_actor_bank
    actor_bank=invocation_actor_bank(port)
    actor_groups=()
    if actor_bank is not None:
        from .native_gradient_partitions import GradientPartitions
        actor_bank.row_groups(plan,device)  # Validate the complete actual actor inventory.
        # Interleaving A0,B1,A2 as actor buckets A={0,2},B={1} changes the
        # shared-base accumulator order (and can change BF16 gradients after
        # prior microbatches). Keep invocation order, with each token once.
        actor_groups=tuple((node.name,torch.arange(offset,offset+len(node.token_ids),device=device),
                            GradientPartitions((len(node.token_ids),)),invocation_index)
            for invocation_index,(node,offset) in enumerate(zip(plan.invocations,plan.offsets))
            if node.token_ids)
    if plan.token_count == 0:
        state = tuple(tuple(torch.cat([item[i][j] for item in external], dim=2 if port.is_attention(i) else 1)
                            for j in range(2 if port.is_attention(i) else
                                           4 if _is_gated_delta(port, i) else 1))
                      for i in range(port.num_layers))
        return {'h_final': h, 'states': state if retain_states else (), 'plan': plan,
                'layer_kinds': tuple('attention' if port.is_attention(i) else
                    'gated_delta' if _is_gated_delta(port, i) else 'finite_convolution'
                    for i in range(port.num_layers)),
                **({'invocation_actors':actor_bank.receipt()} if actor_bank is not None else {})}
    state = []
    masks = {}
    convolution_indices = {}
    attention_workspace = None
    checkpointed = bool(getattr(port, 'checkpoint_layers', False)) and torch.is_grad_enabled()
    group_size = getattr(port, 'checkpoint_layer_group_size', 1)
    if type(group_size) is not int or group_size < 1:
        raise ValueError('checkpoint layer group size must be a positive integer')
    pending_layers = []
    for i, layer in enumerate(port.layers):
        attention = port.is_attention(i)
        gated_delta = _is_gated_delta(port, i)
        window = port.window(i) if attention and hasattr(port, 'window') else None
        if attention and window not in masks:
            from ..common.native_higher_order import active_reference_arithmetic
            if attention_workspace is None and h.is_cuda and active_reference_arithmetic() is None:
                workspace, rows = query_workspace(plan)
                attention_workspace = (workspace, torch.tensor(rows, device=device))
            masks[window] = (None if active_reference_arithmetic() is not None else
                graph_block_mask(plan, device, window) if h.is_cuda else plan.attention_mask(device, window))
        convolution_index = None
        if not attention and not gated_delta:
            width = layer.conv.conv.weight.shape[-1]
            if width not in convolution_indices:
                convolution_indices[width] = _convolution_index(plan, width, range(plan.token_count), device)
                if plan.slot_stops:
                    convolution_indices[width]=(convolution_indices[width],
                        _convolution_stops(plan,width,range(plan.token_count),device))
            convolution_index = convolution_indices[width]
        external_i = tuple(value for item in external for value in item[i])

        def run_layer(value, *imported, index=i, attention=attention, window=window, convolution_index=convolution_index, attention_workspace=attention_workspace):
            layer = port.layers[index]
            if _is_gated_delta(port, index):
                if channel is not None:
                    raise ValueError('the import channel supports attention and finite-convolution layers')
                from .native_gated_delta import project_inputs, replay
                module = layer.linear_attn
                inputs = _actor_delta_inputs(actor_bank,actor_groups,port,layer,value)
                payload = dict(zip(PAYLOAD_FIELDS, inputs))
                captured = tuple(payload[name] for name in PAYLOAD_FIELDS)
                external_fields = tuple(imported[j::4] for j in range(4)) if imported else ((), (), (), ())
                # Empty external blocks are zero-slot identities. Do not let
                # their empty tensors change the layout/dispatch of the real
                # payload (some CPU kernels select arithmetic from strides).
                full = tuple(torch.cat((tensor, *(part for part in extra if part.shape[1])), dim=1)
                             if any(part.shape[1] for part in extra) else tensor
                             for tensor, extra in zip(captured, external_fields))
                outputs = value.new_zeros(value.shape)
                for invocation_index, (node, offset, sequence) in enumerate(
                        zip(plan.invocations, plan.offsets, plan.sequences)):
                    rows = torch.tensor(sequence, device=value.device, dtype=torch.long)
                    ordered = {name: tensor.index_select(1, rows)[0]
                               for name, tensor in zip(PAYLOAD_FIELDS, full)}
                    if plan.slot_stops:
                        first = plan.slot_offsets[invocation_index]
                        flags = torch.tensor(plan.slot_stops[first:first + len(sequence)],
                                             device=value.device, dtype=torch.bool)
                        ordered = {name: torch.where(flags[:, None], tensor.detach(), tensor)
                                   for name, tensor in ordered.items()}
                    positions = {physical: position for position, physical in enumerate(sequence)
                                 if offset <= physical < offset + len(node.token_ids)}
                    if len(positions) != len(node.token_ids):
                        raise ValueError('gated delta logical sequence omits an owned token')
                    owned_rows = torch.arange(offset, offset + len(node.token_ids), device=value.device)
                    owned_positions = torch.tensor([positions[int(row)] for row in owned_rows], device=value.device)
                    result, _, _ = _actor_delta_replay(actor_bank, node.name, invocation_index,
                        len(sequence), len(node.token_ids), index, lambda output_partitions: replay(module, ordered,
                            linear=lambda linear, part: _linear(linear, part),
                            output_positions=owned_positions,
                            output_gradient_partitions=output_partitions))
                    outputs = outputs.index_copy(1, owned_rows, result)
                updated = _actor_finish_delta(actor_bank,actor_groups,port,layer,value,outputs,
                                              layer_index=index)
                return (updated, *captured) if retain_states else (updated,)
            values = _actor_layer_inputs(actor_bank,actor_groups,port,layer,value,attention)
            if attention:
                q, k, v, *gate_values = values
                gate = gate_values[0] if gate_values else None
                if imported and any(value.shape[2] for value in imported[0::2]):
                    k = torch.cat([k, *imported[0::2]], dim=2)
                    v = torch.cat([v, *imported[1::2]], dim=2)
                captured = (k, v)
                q = _rotate(port, q, query_positions, index)
                key_slots=k[:, :, slots].to(q.dtype)
                value_slots = v[:, :, slots].to(q.dtype)
                if stopped_slots is not None:
                    key_slots=torch.where(stopped_slots,key_slots.detach(),key_slots)
                    value_slots=torch.where(stopped_slots,value_slots.detach(),value_slots)
                layer_kl = None
                if channel is not None:
                    key_slots, value_slots, layer_kl = channel.attention(index, k, v, key_slots, value_slots)
                kr = _rotate(port, key_slots, key_positions, index)
                if _fp32_kv_cotangents(port, q):
                    kr, value_slots = kr.float(), value_slots.float()
                observe_attention(index, q, kr, plan, window, layer.self_attn.scaling)
                out = graph_attention(q, kr, value_slots, plan, window,
                                      layer.self_attn.scaling, prepared_mask=masks[window], prepared_workspace=attention_workspace,
                                      precision=getattr(port, 'native_attention_precision', 'ieee'))
                out = _gate_heads(port, out, gate, layer.self_attn.head_dim)
            else:
                gated, c = values
                if imported and any(value.shape[1] for value in imported):
                    gated = torch.cat([gated, *(value for value in imported if value.shape[1])], dim=1)
                captured = (gated,)
                layer_kl = noise = None
                if channel is not None:
                    noise, layer_kl = channel.convolution(index, gated, layer.conv.conv.weight.shape[-1])
                out = _convolve(layer, gated, c, plan, range(plan.token_count), index=convolution_index,
                               **({'noise': noise} if noise is not None else {}))
            updated = _actor_finish(actor_bank,actor_groups,port,layer,value,out,attention,
                                    layer_index=index)
            result = (updated, *captured) if retain_states else (updated,)
            return (*result, layer_kl) if channel is not None else result

        if checkpointed:
            pending_layers.append((run_layer, external_i, 4 if gated_delta else 2 if attention else 1))
            if len(pending_layers) < group_size and i + 1 < len(port.layers):
                continue
            # Freeze callbacks and import counts: backward may run after the
            # surrounding Python loop has advanced or returned.
            group = tuple(pending_layers)
            pending_layers = []
            imports = tuple(value for _, layer_imports, _ in group for value in layer_imports)
            sizes = tuple(len(layer_imports) for _, layer_imports, _ in group)
            def run_group(value, *group_imports, group=group, sizes=sizes):
                offset = 0
                captured = []
                group_kls = []
                for (function, _, _), size in zip(group, sizes):
                    result = function(value, *group_imports[offset:offset + size])
                    offset += size
                    if channel is not None:
                        group_kls.append(result[-1])
                        result = result[:-1]
                    value = result[0]
                    if retain_states:
                        captured.extend(result[1:])
                result = (value, *captured)
                return (*result, *group_kls) if channel is not None else result
            # Dynamic torch.compile fallback must not change saved tensors
            # between forward and recompute. Preserve stable fused norm kernels.
            if getattr(port, 'native_norm_execution', 'source-v1') == 'stable-v1':
                function=run_group
                def stable_norm_group(*args, function=function):
                    from ..maple.model import eager_rms_norm
                    with eager_rms_norm(compiled_only=True):
                        return function(*args)
                run_group=stable_norm_group
            from .native_adapters import capture_native_checkpoint_execution
            run_group = capture_native_checkpoint_execution(run_group)
            from torch.utils.checkpoint import checkpoint
            checkpoint = getattr(port, 'activation_checkpoint', checkpoint)
            updated = checkpoint(run_group, h, *imports, use_reentrant=False,
                                 preserve_rng_state=getattr(port, 'checkpoint_preserve_rng', True))
            if channel is not None:
                for layer_kl in updated[-len(group):]:
                    channel_kl = layer_kl if channel_kl is None else channel_kl + layer_kl
                updated = updated[:-len(group)]
            h = updated[0]
            if retain_states:
                offset = 1
                for _, _, count in group:
                    state.append(updated[offset:offset + count])
                    offset += count
        else:
            updated = run_layer(h, *external_i)
            if channel is not None:
                channel_kl = updated[-1] if channel_kl is None else channel_kl + updated[-1]
                updated = updated[:-1]
            h = updated[0]
            if retain_states:
                state.append(updated[1:])
    return {'h_final': h, 'states': tuple(state), 'plan': plan,
            **({'import_channel': {'sources': channel.sources, 'kl': channel_kl,
                                   'imported_rows': len(channel.imported)}} if channel is not None else {}),
            'layer_kinds': tuple('attention' if port.is_attention(i) else
                'gated_delta' if _is_gated_delta(port, i) else 'finite_convolution'
                for i in range(port.num_layers)),
            **({'invocation_actors':actor_bank.receipt()} if actor_bank is not None else {})}


def forward_reference(port, plan: GraphPlan, adapter=None, *, embeddings=None, external_blocks=None, external_identity=None):
    """Slow invocation-major native-cache oracle, for correctness checks only.

    Each completed source retains raw layer states. Each consumer rotates only
    its imported cache keys to its local positions. Per-invocation cache
    construction and conv1d are independent of the flattened graph mask/gather;
    attention uses the actual native serving kernel to preserve arithmetic.
    """
    device = port.embedding_weight.device
    from .import_channel import active_channel
    if active_channel() is not None:
        raise ValueError('the import channel is applied by the packed graph forward, not the cached oracle')
    if plan.token_count == 0:
        return forward_graph(port, plan, adapter, embeddings=embeddings, external_blocks=external_blocks, external_identity=external_identity)
    from .native_actor_graph import invocation_actor_bank
    actor_bank=invocation_actor_bank(port)
    if actor_bank is not None: actor_bank.row_groups(plan,device)
    external = _external_layers(port, plan, external_blocks, external_identity)
    layer_cache = [[] for _ in port.layers]
    outputs = []
    for invocation_index, (node, offset, logical) in enumerate(zip(plan.invocations, plan.offsets, plan.sequences)):
        count = len(node.token_ids)
        if count == 0:
            continue
        def remap(rows):
            return tuple(row if row < plan.token_count else row-plan.token_count+offset+count for row in rows)
        h = (port.embed(plan.tensor(node.token_ids, device)[None]) if embeddings is None
             else embeddings[:, offset:offset+count])
        if adapter is not None:
            h = adapter(h, plan.tensor(plan.producing[offset:offset+count], device, torch.bool)[None])
        for i, layer in enumerate(port.layers):
            attention = port.is_attention(i)
            gated_delta = _is_gated_delta(port, i)
            values = (() if gated_delta else
                actor_bank.execute(node.name,lambda:_layer_inputs(port,layer,h,attention))
                if actor_bank is not None else _layer_inputs(port,layer,h,attention))
            cache = layer_cache[i]
            if gated_delta:
                from .native_gated_delta import project_inputs, replay
                module = layer.linear_attn
                projected = lambda: project_inputs(module, layer.input_layernorm(h), _linear)
                fields = tuple(actor_bank.execute(node.name, projected) if actor_bank is not None else projected())
                source_fields = tuple(torch.cat([entry[field] for entry in cache] + [fields[field]] +
                    [item[i][field] for item in external], dim=1) for field in range(4))
                cache.append(fields)
                indices = plan.tensor(remap(logical), device)
                payload = {name: tensor.index_select(1, indices)[0]
                           for name, tensor in zip(PAYLOAD_FIELDS, source_fields)}
                if plan.slot_stops:
                    first = plan.slot_offsets[invocation_index]
                    flags = torch.tensor(plan.slot_stops[first:first + len(logical)],
                                         device=device, dtype=torch.bool)
                    payload = {name: torch.where(flags[:, None], tensor.detach(), tensor)
                               for name, tensor in payload.items()}
                own_positions = [position for position, row in enumerate(logical)
                                 if offset <= row < offset + count]
                out, _, _ = _actor_delta_replay(actor_bank, node.name, invocation_index,
                    len(logical), count, i, lambda output_partitions: replay(module, payload,
                        linear=lambda linear, part: _linear(linear, part),
                        output_positions=own_positions,
                        output_gradient_partitions=output_partitions))
                h = (actor_bank.execute(node.name,lambda:_finish_delta(port,layer,h,out))
                     if actor_bank is not None else _finish_delta(port,layer,h,out))

            elif attention:
                q, k, v, *gate_values = values
                gate = gate_values[0] if gate_values else None
                source_k = torch.cat([entry[0] for entry in cache] + [k] + [item[i][0] for item in external], dim=2)
                source_v = torch.cat([entry[1] for entry in cache] + [v] + [item[i][1] for item in external], dim=2)
                cache.append((k, v))
                window = port.window(i) if hasattr(port, 'window') else None
                indices = plan.tensor(remap(logical), device)
                key_slots=source_k[:, :, indices].to(q.dtype)
                value_slots = source_v[:, :, indices].to(q.dtype)
                if plan.slot_stops:
                    start=plan.slot_offsets[plan.node_ids[offset]]
                    flags=plan.tensor(plan.slot_stops[start:start+len(logical)],device,torch.bool)[None,None,:,None]
                    key_slots=torch.where(flags,key_slots.detach(),key_slots)
                    value_slots=torch.where(flags,value_slots.detach(),value_slots)
                kr = _rotate(port, key_slots, torch.arange(len(logical), device=device), i)
                query_positions = plan.own_positions[offset:offset+count]
                qr = _rotate(port, q, plan.tensor(query_positions, device), i)
                layout = AttentionLayout(query_positions, len(logical))
                if _fp32_kv_cotangents(port, q):
                    kr, value_slots = kr.float(), value_slots.float()
                out = graph_attention(qr, kr, value_slots, layout, window, layer.self_attn.scaling,
                                      precision=getattr(port, 'native_attention_precision', 'ieee'))
                out = _gate_heads(port, out, gate, layer.self_attn.head_dim)

            else:
                gated, c = values
                source = torch.cat([entry[0] for entry in cache] + [gated] + [item[i][0] for item in external], dim=1)
                cache.append((gated,))
                kernel = layer.conv.conv
                width = kernel.weight.shape[-1]
                # Keep the invocation-major cache oracle independent of the
                # graph gather while batching its finite windows. The old
                # per-token loop retained one autograd graph per token and
                # made complete long-chain gradient checks impractical.
                indices, padding, stopped = [], [], []
                for local in range(count):
                    history = remap(plan.history(offset+local, width))
                    pad = width-len(history)
                    indices.append((0,)*pad + history)
                    padding.append((True,)*pad + (False,)*len(history))
                    stopped.append((False,)*pad + plan.history_stops(offset+local, width))
                data = source[:, plan.tensor(indices, device)]
                if plan.slot_stops:
                    flags = plan.tensor(stopped, device, torch.bool)[None,:,:,None]
                    data = torch.where(flags, data.detach(), data)
                data = data.masked_fill(plan.tensor(padding, device, torch.bool)[None,:,:,None], 0)
                out = _finite_convolution(kernel, data, c)
            if not gated_delta:
                h = (actor_bank.execute(node.name,lambda:_finish(port,layer,h,out,attention))
                     if actor_bank is not None else _finish(port,layer,h,out,attention))
        outputs.append(h)
    states = tuple(tuple(torch.cat([entry[field] for entry in cache], dim=2 if port.is_attention(i) else 1)
                         for field in range(len(cache[0]))) for i, cache in enumerate(layer_cache))
    if external:
        states = tuple(tuple(torch.cat([field, *[item[i][j] for item in external]], dim=2 if port.is_attention(i) else 1)
                             for j, field in enumerate(values)) for i, values in enumerate(states))
    return {'h_final': torch.cat(outputs, dim=1), 'states': states, 'plan': plan,
            'layer_kinds': tuple('attention' if port.is_attention(i) else
                'gated_delta' if _is_gated_delta(port, i) else 'finite_convolution'
                for i in range(port.num_layers)),
            **({'invocation_actors':actor_bank.receipt()} if actor_bank is not None else {})}


PRODUCE_OPEN = '<|neuralese_produce|>'
PRODUCE_CLOSE = '<|/neuralese_produce|>'
CONSUME_OPEN = '<|neuralese_consume|>'
CONSUME_CLOSE = '<|/neuralese_consume|>'
ROLE_MARKERS = (PRODUCE_OPEN, PRODUCE_CLOSE, CONSUME_OPEN, CONSUME_CLOSE)


_flex = {}


def native_causal_mask(batch, head, q, kv, starts, ends, query_count):
    """One causal predicate shared by native forward and explicit KV adjoint."""
    valid = q < query_count
    safe_q = q.clamp(max=query_count-1)
    return valid & (kv >= starts[safe_q]) & (kv <= ends[safe_q])


@lru_cache(maxsize=64)
def _decode_block_geometry(device, key_blocks, first, last):
    """Immutable one-query block indices only; never cache invocation bounds.

    Successive decode positions normally share this geometry for 128 tokens.
    The finite LRU bounds GPU metadata retention across contexts/devices.
    """
    from torch.nn.attention.flex_attention import BlockMask
    selected = list(range(first, last+1))
    remaining = list(range(first)) + list(range(last+1, key_blocks))
    counts = torch.tensor([[[len(selected)]]], dtype=torch.int32, device=device)
    indices = torch.tensor([[[selected+remaining]]], dtype=torch.int32, device=device)
    return BlockMask.from_kv_blocks(counts, indices, BLOCK_SIZE=128)


def _decode_block_mask(plan, device, window):
    from torch.nn.attention.flex_attention import BlockMask
    end = plan.query_positions[0]
    start = max(0, end-window+1) if window is not None else 0
    key_blocks = (plan.key_count+127)//128
    geometry = _decode_block_geometry(torch.device(device), key_blocks, start//128, min(end//128,key_blocks-1))
    # A device fill avoids blocking one-element host-to-device tensor copies.
    starts = torch.full((1,), start, dtype=torch.long, device=device)
    ends = torch.full((1,), end, dtype=torch.long, device=device)
    def mask_mod(batch, head, q, kv):
        return native_causal_mask(batch, head, q, kv, starts, ends, 1)
    mask = BlockMask((1, plan.key_count), geometry.kv_num_blocks, geometry.kv_indices,
        None, None, geometry.q_num_blocks, geometry.q_indices, None, None,
        geometry.BLOCK_SIZE, mask_mod)
    mask._natlang_bounds = (starts, ends)
    return mask


def graph_block_mask(plan, device, window=None):
    """Sparse 128-token geometry without allocating a token-by-token matrix."""
    from torch.nn.attention.flex_attention import BlockMask
    if (isinstance(plan, AttentionLayout) and plan.token_count == 1
            and not torch.is_grad_enabled() and 0 <= plan.query_positions[0] < plan.key_count):
        return _decode_block_mask(plan, device, window)
    if isinstance(plan, GraphPlan):
        plan, _ = query_workspace(plan)
    starts, ends = plan.bounds(device, window)
    block = 128
    padding = (-plan.token_count) % block
    lo = F.pad(starts, (0, padding), value=len(plan.slot_sources))
    hi = F.pad(ends, (0, padding), value=-1)
    min_lo = lo.view(-1, block).amin(1)[None, None, :, None]
    max_hi = hi.view(-1, block).amax(1)[None, None, :, None]
    klo = torch.arange(0, len(plan.slot_sources), block, device=device)[None, None, None]
    khi = (klo+block-1).clamp(max=len(plan.slot_sources)-1)
    # Flex runs partial blocks before full blocks. That changes online
    # softmax accumulation order when equivalent graph/cache layouts classify
    # the same visible key differently. One chronological masked traversal
    # preserves native sparse tensor cores and the exact causal predicate.
    partial = (khi >= min_lo) & (klo <= max_hi)

    def order(mask):
        return (mask.sum(-1).to(torch.int32),
                torch.argsort(mask.to(torch.int8), dim=-1, descending=True, stable=True).to(torch.int32))

    def mask_mod(batch, head, q, kv):
        return native_causal_mask(batch, head, q, kv, starts, ends, starts.shape[0])

    counts, indices = order(partial)
    mask = BlockMask.from_kv_blocks(counts, indices,
        BLOCK_SIZE=block, mask_mod=mask_mod,
        seq_lengths=(plan.token_count, len(plan.slot_sources)))
    mask._natlang_bounds = (starts, ends)
    return mask


def graph_attention(q, k, v, plan, window, scale, *, flex=None, prepared_mask=None, prepared_workspace=None,
                    precision='ieee'):
    global _flex
    from .native_precision import NATIVE_ATTENTION_PRECISIONS
    if precision not in NATIVE_ATTENTION_PRECISIONS:
        raise ValueError('unsupported native attention precision: ' + str(precision))
    from ..common.native_higher_order import active_reference_arithmetic,reference_attention
    if active_reference_arithmetic() is not None:
        return reference_attention(q,k,v,plan,window,scale)
    head_width = q.shape[-1]
    if q.is_cuda and head_width < 16:
        q, k, v = (F.pad(value, (0, 16-head_width)) for value in (q, k, v))
    if flex is None:
        flex = q.is_cuda
    if flex:
        from ..common.attention_backend import flex_kernel_options
        physical_rows = None
        if isinstance(plan, GraphPlan):
            if prepared_workspace is None:
                workspace, physical_rows = query_workspace(plan)
                physical_rows = torch.tensor(physical_rows, device=q.device)
            else:
                workspace, physical_rows = prepared_workspace
            # Pad only attention Q/output workspace. Embeddings, residuals,
            # layer norms and feed-forward never execute padding token rows.
            pieces = []
            for offset, node in zip(plan.offsets, plan.invocations):
                count = len(node.token_ids)
                if count:
                    pieces.append(F.pad(q[:, :, offset:offset+count], (0, 0, 0, (-count) % 128)))
            q = torch.cat(pieces, dim=2)
            plan = workspace
        block_mask = prepared_mask if prepared_mask is not None else graph_block_mask(plan, q.device, window)
        options = {**flex_kernel_options(float32=q.dtype == torch.float32),
                   **({'FLOAT32_PRECISION': repr(precision)} if q.dtype == torch.float32 else {}),
                   'BACKEND': 'TRITON', 'NATLANG_FIXED_DELTA': True}
        if q.dtype == torch.float32 and precision == 'tf32x3':
            # Avoid the width128 default's excessive shared-memory pipeline on
            # GB10; this changes staging, not the chronological reduction order.
            options['num_stages'] = 1
        if q.dtype == torch.bfloat16 and k.dtype == v.dtype == torch.float32:
            from ..common.native_attention_carrier import kv_carrier_attention
            result = kv_carrier_attention(q,k,v,block_mask=block_mask,scale=scale,kernel_options=options)
        else:
            compiled = _compiled_flex(q, k, v, scale,
                precision=precision if q.dtype == torch.float32 else 'ieee')
            (result, _raw_lse) = compiled(q, k, v, block_mask=block_mask,scale=scale,kernel_options=options)
        result = result[..., :head_width]
        return result if physical_rows is None else result.index_select(2, physical_rows)

    mask = prepared_mask if prepared_mask is not None else plan.attention_mask(q.device, window)

    def dense(query, key, value, visible):
        if not query.is_cuda and query.dtype == torch.bfloat16 and key.dtype == value.dtype == torch.float32:
            from ..common.native_attention_carrier import cpu_kv_carrier_attention
            return cpu_kv_carrier_attention(query, key, value, mask=visible, scale=scale)
        return F.scaled_dot_product_attention(query, key, value, attn_mask=visible, scale=scale, enable_gqa=True)

    if not isinstance(plan, GraphPlan):
        if q.device.type == 'cpu' and q.shape[-2]:
            starts, ends = plan.bounds(q.device, window)
            if (q.dtype == k.dtype == v.dtype == torch.float32 and torch.is_grad_enabled()
                    and any(value.requires_grad for value in (q,k,v))):
                from ..common.native_attention_carrier import cpu_flash_rows
                return cpu_flash_rows(q,k,v,mask=mask,starts=starts.tolist(),
                    ends=(ends+1).tolist(),scale=scale)[..., :head_width]
            return torch.cat([
                dense(q[:, :, row:row+1], k[:, :, int(starts[row]):int(ends[row])+1],
                      v[:, :, int(starts[row]):int(ends[row])+1],
                      mask[..., row:row+1, int(starts[row]):int(ends[row])+1])
                for row in range(q.shape[-2])
            ], dim=2)[..., :head_width]
        return dense(q, k, v, mask)[..., :head_width]
    # Dense SDPA kernels reduce each query row in key-index order with
    # vector-width body/tail splits and key blocks counted from key slot zero.
    # A whole-graph call therefore gives the same logical row different
    # arithmetic at different slot origins (another invocation's padded slots
    # precede it), so equal invocations, and graph versus cached execution,
    # stop being exactly equal. Like the Flex path's invocation-local tile
    # origins, attend each invocation over its own slot range, which starts at
    # that invocation's logical position zero exactly as a cached execution of
    # the same sequence does. The visibility predicate is unchanged.
    pieces = []
    for index, (offset, node) in enumerate(zip(plan.offsets, plan.invocations)):
        count = len(node.token_ids)
        if not count:
            continue
        lo = plan.slot_offsets[index]
        hi = lo + max(plan.own_positions[offset:offset+count]) + 1
        query = q[:, :, offset:offset+count]
        key, value = k[:, :, lo:hi], v[:, :, lo:hi]
        visible = mask[..., offset:offset+count, lo:hi]
        if query.device.type == 'cpu':
            # CPU SDPA can select a different reduction path when Q has two
            # rows instead of one. Future causal keys are masked, but leaving
            # them in the SDPA dimension also changes CPU reduction geometry.
            # Match the exact logical prefix/window of each cached append,
            # while retaining a single layer-major graph traversal and its
            # joint gradients.
            if (query.dtype == key.dtype == value.dtype == torch.float32 and torch.is_grad_enabled()
                    and any(item.requires_grad for item in (query,key,value))):
                from ..common.native_attention_carrier import cpu_flash_rows
                ends=[plan.own_positions[offset+row]+1 for row in range(count)]
                starts=[max(0,end-window) if window is not None else 0 for end in ends]
                pieces.append(cpu_flash_rows(query,key,value,mask=visible,starts=starts,ends=ends,scale=scale))
                continue
            for row in range(count):
                end = plan.own_positions[offset+row] + 1
                start = max(0, end-window) if window is not None else 0
                key_start, key_end = start, end
                pieces.append(dense(query[:, :, row:row+1],
                                    key[:, :, key_start:key_end],
                                    value[:, :, key_start:key_end],
                                    visible[..., row:row+1, key_start:key_end]))
        else:
            pieces.append(dense(query, key, value, visible))
    if not pieces:
        return q.new_empty((*q.shape[:-1], v.shape[-1]))[..., :head_width]
    return torch.cat(pieces, dim=2)[..., :head_width]


class SharedStateModel(nn.Module):
    """Four role-token rows and an embedding-space adapter, with native weights.

    Marker rows are trainable inputs AND output logits. New execution never
    calls PortHeads or NeuraleseProjection. The wrapped legacy port's two old
    marker overrides are bypassed even when their reserved rows are reused.
    """
    def __init__(self, port, marker_ids, rank=8, token_override_ids=(), token_override_dtype=torch.float32,
                 sparse_row_dtype=torch.float32, native_norm_execution=None, adapter_dtype=torch.float32):
        super().__init__()
        if len(marker_ids) != 4 or len(set(marker_ids)) != 4:
            raise ValueError('shared-state Neuralese requires four distinct marker IDs')
        if min(marker_ids) < 0 or max(marker_ids) >= port.embedding_weight.shape[0]:
            raise ValueError('role markers must have actual input and output vocabulary rows')
        self.port = port
        from .native_parameter_precision import configure_norm_execution
        configure_norm_execution(self, native_norm_execution)
        for name in ('control_rows', 'control_head_rows'):
            if hasattr(port, name):
                getattr(port, name).requires_grad_(False)
        self.marker_ids = tuple(marker_ids)
        weight = port.embedding_weight
        self.input_rows = nn.Parameter(weight[list(marker_ids)].detach().to(dtype=sparse_row_dtype or weight.dtype).clone())
        self.tied = port.output_weight is weight
        if not self.tied:
            self.output_rows = nn.Parameter(port.output_weight[list(marker_ids)].detach().to(
                dtype=sparse_row_dtype or port.output_weight.dtype).clone())
        # FP32 by default; an all-BF16 profile (LFM3, bf16-stochastic-rounding-v1) keeps the adapter in BF16 too.
        self.adapter = LowRankTokenEmbedding(weight.shape[1], rank, device=weight.device, dtype=adapter_dtype)
        self.token_override_ids = ()
        self.add_token_overrides(token_override_ids, dtype=token_override_dtype)

    def add_token_overrides(self, token_ids, *, dtype=torch.float32):
        """Add separately named sparse rows initialized from the unchanged pinned base."""
        token_ids = tuple(token_ids)
        if token_ids == self.token_override_ids:
            return False
        if self.token_override_ids:
            raise ValueError('existing sparse token overrides cannot be replaced')
        if (len(set(token_ids)) != len(token_ids) or set(token_ids) & set(self.marker_ids)
                or any(type(token) is not int or not 0 <= token < self.port.embedding_weight.shape[0]
                       for token in token_ids)):
            raise ValueError('sparse token overrides require distinct actual non-role vocabulary IDs')
        if token_ids:
            self.extra_input_rows = nn.Parameter(self.port.embedding_weight[list(token_ids)].detach().to(
                dtype=dtype or self.port.embedding_weight.dtype).clone())
            if not self.tied:
                self.extra_output_rows = nn.Parameter(self.port.output_weight[list(token_ids)].detach().to(
                    dtype=dtype or self.port.output_weight.dtype).clone())
        self.token_override_ids = token_ids
        return bool(token_ids)

    def embed(self, ids):
        from .native_weight_carrier import stored_embedding, widen_direct_parameter
        result = stored_embedding(ids, self.port.embedding_weight)
        input_rows = widen_direct_parameter(self.input_rows)
        extra_input_rows = (widen_direct_parameter(self.extra_input_rows)
                            if self.token_override_ids else None)
        for index, token in enumerate(self.marker_ids):
            result = torch.where((ids == token)[..., None], input_rows[index].to(result.dtype), result)
        for index, token in enumerate(self.token_override_ids):
            result = torch.where((ids == token)[..., None], extra_input_rows[index].to(result.dtype), result)
        return result

    def logits(self, h):
        """Head logits. In inference (serving, scoring, sentinels) they leave the head GEMM in FP32 (``HEAD_LOGITS``):
        rounded to BF16, a logit near |20| moves in steps of 0.125 and per-token log-probs by up to ~0.06 nats."""
        from .readout_storage import readout_weight
        normalized = self.port.final_norm(h)
        force = getattr(self, 'native_shared_execution', 'source-v1') == 'ffn-stable-v1'
        out = torch.float32 if HEAD_LOGITS_FP32 and normalized.dtype == torch.bfloat16 else None
        logits = _linear_weight(normalized, readout_weight(self.port, self.port.output_weight, normalized.dtype), precision=getattr(self, "native_linear_precision", "ieee"), force_invariant=force, output_dtype=out)
        from .native_weight_carrier import widen_direct_parameter
        rows = widen_direct_parameter(self.input_rows if self.tied else self.output_rows)
        logits = logits.clone()
        logits[..., list(self.marker_ids)] = _linear_weight(normalized, rows.to(normalized.dtype), precision=getattr(self, "native_linear_precision", "ieee"), force_invariant=force, output_dtype=out).to(logits.dtype)
        if self.token_override_ids:
            extra = widen_direct_parameter(self.extra_input_rows if self.tied else self.extra_output_rows)
            baseline = self.port.output_weight[list(self.token_override_ids)].to(normalized.dtype)
            delta = extra.to(normalized.dtype) - baseline
            logits[..., list(self.token_override_ids)] += _linear_weight(normalized, delta, precision=getattr(self, 'native_linear_precision', 'ieee'), force_invariant=force, output_dtype=out).to(logits.dtype)
        return logits

    def forward(self, plan, *, embeddings=None, reference=False, external_blocks=None, external_identity=None, retain_states=True):
        from .native_gradient_partitions import GradientPartitions, gradient_partitions
        partitions = None if reference else GradientPartitions(tuple(len(node.token_ids) for node in plan.invocations))
        with gradient_partitions(partitions):
            return self._forward_impl(plan, embeddings=embeddings, reference=reference,
                external_blocks=external_blocks, external_identity=external_identity, retain_states=retain_states)

    def _forward_impl(self, plan, *, embeddings=None, reference=False, external_blocks=None, external_identity=None, retain_states=True):
        ids = plan.tensor([t for node in plan.invocations for t in node.token_ids], self.input_rows.device)
        from .native_gradient_partitions import gradient_partitions
        with gradient_partitions(None):
            raw = self.embed(ids[None]) if embeddings is None else embeddings
        fn = forward_reference if reference else forward_graph
        kwargs = {} if reference else {'retain_states': retain_states}
        result = fn(self.port, plan, self.adapter, embeddings=raw, external_blocks=external_blocks, external_identity=external_identity, **kwargs)
        result['embeddings'] = raw
        result['token_ids'] = ids
        if plan.external_names:
            result['embeddings'] = torch.cat([raw, *[external_blocks[name].embeddings[None].to(raw) for name in plan.external_names]], dim=1)
            result['token_ids'] = torch.cat([ids, *[external_blocks[name].token_ids.to(ids.device) for name in plan.external_names]])
        return result


def capture_invocation_span(result, invocation, start, stop):
    """Export a logical producing span, including any imported slots inside it.

    `start`/`stop` identify own-token boundaries in the invocation. Unlike a
    physical tensor slice, a logical span includes intervening alias slots.
    """
    plan = result['plan']
    index = next((i for i, node in enumerate(plan.invocations) if node.name == invocation), None)
    if index is None:
        raise ValueError('capture invocation is not present in the graph')
    node = plan.invocations[index]
    if not 0 <= start <= stop <= len(node.token_ids):
        raise ValueError('capture span is outside invocation tokens')
    if not any(a <= start and stop <= b for a, b in node.producing):
        raise ValueError('capture requires an explicitly producing span')
    offset = plan.offsets[index]
    lo, hi = plan.boundaries[index][start], plan.boundaries[index][stop]
    return _capture_logical(result, index, lo, hi)


def capture_logical_span(result, invocation, start, stop):
    plan = result['plan']
    index = next((i for i, node in enumerate(plan.invocations) if node.name == invocation), None)
    if index is None or not any(a <= start <= stop <= b for a, b in plan.invocations[index].logical_producing):
        raise ValueError('capture requires an explicitly declared logical producing span')
    return _capture_logical(result, index, start, stop)


def _capture_logical(result, index, start, stop):
    plan = result['plan']
    sources = plan.sequences[index][start:stop]
    device = result['h_final'].device
    rows = plan.tensor(sources, device)
    layers = []
    for values in result['states']:
        if result['layer_kinds'][len(layers)] == 'attention':
            layers.append({'kind': 'attention', 'raw_k': values[0][0, :, rows].transpose(0, 1),
                           'v': values[1][0, :, rows].transpose(0, 1)})
        elif result['layer_kinds'][len(layers)] == 'gated_delta':
            layers.append({'kind': 'gated_delta', **{name: values[field][0, rows]
                for field, name in enumerate(PAYLOAD_FIELDS)}})
        else:
            layers.append({'kind': 'finite_convolution', 'gated_inputs': values[0][0, rows]})
    return {'positions': torch.arange(start, stop, device=device), 'layers': tuple(layers),
            'token_ids': result['token_ids'][rows], 'embeddings': result['embeddings'][0, rows]}


def capture_block(result, invocation, start, stop, **metadata):
    from .state_block import NativeStateBlock
    actors=result.get('invocation_actors')
    if actors is not None:
        actor=actors['invocations'][invocation]
        for key,value in {**actor['native_identity'],'adapter_binding':actor['adapter_binding']}.items():
            if key in metadata and metadata[key]!=value:
                raise ValueError('captured native state metadata differs from its actual invocation actor')
            metadata[key]=value
    block = NativeStateBlock(**metadata, **capture_invocation_span(result, invocation, start, stop))
    block.validate()
    return block


@dataclass(frozen=True)
class RoleTokens:
    produce_open: int
    produce_close: int
    consume_open: int
    consume_close: int

    @property
    def ids(self):
        return (self.produce_open, self.produce_close, self.consume_open, self.consume_close)


def provision_role_tokenizer(tokenizer):
    """Provision only the shared four role entries, without constructing weights."""
    import inspect
    modern = 'replace_extra_special_tokens' in inspect.signature(tokenizer.add_special_tokens).parameters
    key = 'extra_special_tokens' if modern else 'additional_special_tokens'
    option = 'replace_extra_special_tokens' if modern else 'replace_additional_special_tokens'
    tokenizer.add_special_tokens({key: list(ROLE_MARKERS)}, **{option: False})
    ids = tuple(tokenizer.convert_tokens_to_ids(marker) for marker in ROLE_MARKERS)
    if len(set(ids)) != 4 or any(i is None or i == tokenizer.unk_token_id for i in ids):
        raise ValueError('tokenizer failed to provision four distinct Neuralese role markers')
    return ids


def provision_role_tokens(port, tokenizer):
    """Add four actual special tokens without stealing meaningful vocabulary rows.

    Existing tokenizer files/checkpoints remain immutable; the caller saves the
    expanded tokenizer and this model's marker contract with its new lineage.
    Both HF backbones and the native Mellum/Maple wrapper are supported.
    """
    ids = provision_role_tokenizer(tokenizer)
    target = max(max(tokenizer.get_vocab().values())+1, port.embedding_weight.shape[0])
    old_input = port.hf.get_input_embeddings()
    old_output = port.hf.get_output_embeddings()
    tied = old_input.weight is old_output.weight
    if target > old_input.weight.shape[0]:
        # Implement the exact embedding/head resize for both the HF model and
        # native Mellum wrapper; no broad model reinitialization or row reuse.
        embedding = nn.Embedding(target, old_input.weight.shape[1], device=old_input.weight.device,
                                 dtype=old_input.weight.dtype)
        with torch.no_grad():
            embedding.weight[:old_input.weight.shape[0]].copy_(old_input.weight)
            embedding.weight[old_input.weight.shape[0]:].copy_(old_input.weight.float().mean(0))
        embedding.weight.requires_grad_(old_input.weight.requires_grad)
        text_model = getattr(port, 'text', None)
        if text_model is None:
            embedding_name = next((name for name, module in port.hf.named_modules() if module is old_input), None)
            if embedding_name is not None and '.' in embedding_name:
                text_model = port.hf.get_submodule(embedding_name.rpartition('.')[0])
            else:
                text_model = port.hf.model
        text_model.embed_tokens = embedding
        if tied:
            old_output.weight = embedding.weight
            if hasattr(old_output, 'out_features'):
                old_output.out_features = target
        else:
            if getattr(old_output, 'bias', None) is not None:
                raise ValueError('shared-state vocabulary expansion requires the declared bias-free LM head')
            head = nn.Linear(old_output.weight.shape[1], target, bias=False,
                             device=old_output.weight.device, dtype=old_output.weight.dtype)
            with torch.no_grad():
                head.weight[:old_output.weight.shape[0]].copy_(old_output.weight)
                head.weight[old_output.weight.shape[0]:].copy_(old_output.weight.float().mean(0))
            head.weight.requires_grad_(old_output.weight.requires_grad)
            port.hf.lm_head = head
        for configuration in (port.config, getattr(text_model, 'config', None),
                              port.hf.config, getattr(port.hf.model, 'config', None)):
            if configuration is not None:
                configuration.vocab_size = target
    return RoleTokens(*ids)


def native_step(model, ids, cache=None, *, producing=False, embeddings=None, position_memory=None, position_memory_scope=None):
    """Incremental inference with the exact same native layer math as the DAG.

    Returned layer tensors cover only this chunk, retaining autograd when used
    for an exact reference. Cached keys are already rotated at consumer-local
    positions; block capture stores the raw keys separately in the result.
    ``embeddings`` ([1, tokens, width]) replaces ``model.embed(ids)``, as in the
    graph forward: learned operator rows substitute their token positions.
    """
    from .lfm2_port import PortCache, ConvState, DeltaState, _attend_static_kv, append_kv
    port = model.port
    if ids.ndim != 2 or ids.shape[0] != 1:
        raise ValueError('native_step requires one token sequence')
    cache = cache or PortCache.empty(port.num_layers)
    if cache.pad is not None or len(set(cache.lengths)) != 1:
        raise ValueError('native state requires an unpadded cache with aligned layer positions')
    start = cache.lengths[0]
    fixed_kv = getattr(port, 'fixed_capacity_kv', None)
    kv_buckets = getattr(port, 'static_kv_buckets', None)
    use_static_pos = bool(fixed_kv) if fixed_kv is not None else (ids.device.type == 'tpu')
    if use_static_pos and ids.shape[1] > 0:
        positions = torch.arange(ids.shape[1], device=ids.device) + torch.tensor(
            start, dtype=torch.long, device=ids.device
        )
    else:
        positions = torch.arange(start, start+ids.shape[1], device=ids.device)
    raw = model.embed(ids) if embeddings is None else embeddings
    if embeddings is not None and tuple(embeddings.shape[:2]) != tuple(ids.shape):
        raise ValueError('native_step embeddings must cover exactly its token IDs')
    if ids.shape[1] == 0:
        # An empty span carries the exact model/layer layout but consumes no
        # positions and does not mutate the consumer's hybrid or attention state.
        layers = []
        for index, layer in enumerate(port.layers):
            if port.is_attention(index):
                attn = layer.self_attn
                shape = (0, attn.k_proj.out_features // attn.head_dim, attn.head_dim)
                layers.append({'kind': 'attention', 'raw_k': raw.new_empty(shape, dtype=torch.float32), 'v': raw.new_empty(shape, dtype=torch.float32)})
            elif _is_gated_delta(port, index):
                module = layer.linear_attn
                widths = payload_widths(module)
                layers.append({'kind': 'gated_delta',
                    **{name: raw.new_empty((0, width)) for name, width in widths.items()}})
            else:
                from .shared_execution import convolution_state_dtype
                layers.append({'kind': 'finite_convolution',
                               'gated_inputs': raw.new_empty((0, layer.conv.conv.weight.shape[0]), dtype=convolution_state_dtype(port))})
        return {'h_final': raw, 'cache': cache, 'token_ids': ids[0], 'embeddings': raw[0],
                'positions': positions, 'layers': tuple(layers)}
    mask = torch.full(ids.shape, producing, device=ids.device, dtype=torch.bool) if isinstance(producing, bool) else producing
    # Keep training's explicit zero gradients (and momentum/decay semantics).
    # Ordinary inference has no adapter contribution and needs no two GEMMs.
    h = raw if producing is False and not torch.is_grad_enabled() else model.adapter(raw, mask)
    states, captures = [], []
    masks = {}
    rotary_tables = {}
    layout = AttentionLayout(tuple(range(start, start+ids.shape[1])), start+ids.shape[1])
    pm = position_memory if position_memory is not None else getattr(model, '_position_memory', None)
    pm_reader = pm.reader if pm is not None else None
    pm_retrieved = None
    pm_ffn_z = None
    pm_kv_editor_out = None
    pm_control_deltas = None
    pm_hits_tensor = None
    pm_tokens = 0
    for i, layer in enumerate(port.layers):
        if pm is not None and i == pm_reader.query_layer:
            pm_query = pm_reader.query(h)
            if position_memory_scope is not None:
                pm_retrieved, pm_hit_mask = pm.lookup(pm_query, hidden=h, scope=position_memory_scope)
            else:
                pm_retrieved, pm_hit_mask = pm.lookup(pm_query, hidden=h)
            pm_hits_tensor = pm_hit_mask.detach().sum(dtype=torch.int64)
            pm_tokens = int(pm_hit_mask.numel())
            if pm_reader.has_ffn_hyperlora:
                pm_ffn_val = pm.ffn_hyperlora_value(pm_retrieved) if hasattr(pm, "ffn_hyperlora_value") else pm_retrieved
                pm_ffn_z = pm_reader.ffn_hyperlora.encode_context(pm_ffn_val)
            if getattr(pm, "kv_editor_active", False):
                pm_kv_editor_out = pm.compute_kv_edits(h, retrieved=pm_retrieved, hit_mask=pm_hit_mask)
            if getattr(pm, "control_projector_active", False):
                pm_control_deltas = pm.compute_control_vectors(h, retrieved=pm_retrieved, hit_mask=pm_hit_mask)
        pm_kv_edit = None
        if pm_retrieved is not None:
            if pm_control_deltas is not None and i in pm_control_deltas:
                h = h + pm_control_deltas[i].to(device=h.device, dtype=h.dtype)
            h, pm_kv_edit = pm_reader.apply_layer(i, h, pm_retrieved)
        if _is_gated_delta(port, i):
            from .native_gated_delta import project_inputs, replay
            module = layer.linear_attn
            projected = project_inputs(module, layer.input_layernorm(h), lambda linear, value: linear(value))
            payload = {name: value[0] for name, value in zip(PAYLOAD_FIELDS, projected)}
            captures.append({'kind': 'gated_delta', **payload})
            previous = cache.states[i]
            out, conv_state, recurrent_state = replay(
                module, payload,
                conv_prefix=previous.conv if isinstance(previous, DeltaState) else None,
                recurrent_state=previous.recurrent if isinstance(previous, DeltaState) else None)
            states.append(DeltaState(conv_state, recurrent_state))
            h = h + out
            if pm_reader is not None and pm_retrieved is not None and pm_reader.has_ffn_layer(i):
                h = _ffn_with_position_memory(
                    port, layer, h, layer_index=i, reader=pm_reader, retrieved=pm_retrieved, ffn_z=pm_ffn_z
                )
            else:
                h = model.port._feed_forward(layer, h)
            continue
        attention = port.is_attention(i)
        values = _layer_inputs(port, layer, h, attention)
        previous = cache.states[i]
        if attention:
            q, k, v, *gate_values = values
            gate = gate_values[0] if gate_values else None
            if pm_kv_edit is not None:
                dk, dv = pm_kv_edit.unbind(2)
                k = k + dk.transpose(1, 2).to(k)
                v = v + dv.transpose(1, 2).to(v)
            if pm_kv_editor_out is not None and i in pm_kv_editor_out.delta_k:
                k = k + pm_kv_editor_out.delta_k[i].transpose(1, 2).to(k)
                v = v + pm_kv_editor_out.delta_v[i].transpose(1, 2).to(v)
            captures.append({'kind': 'attention', 'raw_k': k[0].transpose(0, 1), 'v': v[0].transpose(0, 1)})
            rotary_key = (q.device, q.dtype)
            if rotary_key not in rotary_tables:
                rotary_tables[rotary_key] = _rotary_tables(port, q, positions)
            q, rotated_k = _rotate_pair(port, q, k.to(q.dtype), positions, i,
                                        tables=rotary_tables[rotary_key])
            value_slots = v.to(q.dtype)
            if _fp32_kv_cotangents(port, q):
                rotated_k, value_slots = rotated_k.float(), value_slots.float()
            state = append_kv(previous, rotated_k, value_slots, static=not torch.is_grad_enabled(),
                              fixed_capacity=fixed_kv, static_kv_buckets=kv_buckets)
            window = port.window(i) if hasattr(port, 'window') else None
            if state.is_fixed_capacity:
                out = _attend_static_kv(layer.self_attn, q, state.static_k, state.static_v,
                                        ids.shape[1], state.length, window=window)
            else:
                if window not in masks:
                    masks[window] = graph_block_mask(layout, ids.device, window) if ids.is_cuda else layout.attention_mask(ids.device, window)
                out = graph_attention(q, state.k, state.v, layout, window, layer.self_attn.scaling,
                                      prepared_mask=masks[window],
                                      precision=getattr(port, 'native_attention_precision', 'ieee'))
            if pm_kv_editor_out is not None and i in pm_kv_editor_out.prefix_k:
                pref_out = pm.kv_editor.attend_prefix(
                    q, pm_kv_editor_out.prefix_k[i], pm_kv_editor_out.prefix_v[i], layer.self_attn.scaling
                )
                if pref_out is not None:
                    out = out + pref_out.to(out.dtype)
            out = _gate_heads(port, out, gate, layer.self_attn.head_dim)

        else:
            gated, c = values
            captures.append({'kind': 'finite_convolution', 'gated_inputs': gated[0]})
            gated_channels = gated.transpose(1, 2)
            prefix = (gated_channels.new_zeros(1, gated_channels.shape[1], port.conv_window)
                      if previous is None else previous.window)
            full = torch.cat([prefix, gated_channels], dim=2)
            if full.dtype==torch.float64:
                from .state_gather import gather_convolution_state
                indices=(torch.arange(ids.shape[1],device=ids.device)[:,None]
                    +torch.arange(layer.conv.conv.weight.shape[-1],device=ids.device)[None])
                histories=gather_convolution_state(full.transpose(1,2),indices)
            else:
                histories = full.unfold(2, layer.conv.conv.weight.shape[-1], 1).permute(0, 2, 3, 1)
            out = _finite_convolution(layer.conv.conv, histories, c)
            state = ConvState(full[:, :, -port.conv_window:])
        states.append(state)
        h = _finish(
            port, layer, h, out, attention,
            layer_index=i, position_reader=pm_reader, retrieved=pm_retrieved, ffn_z=pm_ffn_z,
        )
    result = {'h_final': h, 'cache': PortCache(tuple(states), (start+ids.shape[1],)*port.num_layers),
              'token_ids': ids[0], 'embeddings': raw[0], 'positions': positions, 'layers': tuple(captures)}
    if pm is not None:
        result['position_memory_hits'] = _LazyHitCount(pm_hits_tensor) if pm_hits_tensor is not None else 0
        if pm_hits_tensor is not None:
            result['position_memory_hits_tensor'] = pm_hits_tensor
        result['position_memory_tokens'] = pm_tokens
    return result


def truncate_step_cache(base, output, keep):
    """The cache after the first ``keep`` tokens of a native_step chunk ``output`` run from ``base`` (speculative
    verification: the chunk is a drawn token and its drafts, and only an accepted prefix stays). Attention layers keep
    their first positions (a static buffer is shared: ``adopt_step_cache`` makes the kept length its append frontier);
    a finite convolution's window is the last inputs of [base window, the chunk's first ``keep`` gated inputs], exactly
    what native_step stores after those tokens. None when a layer's state cannot be cut (gated delta recurrence)."""
    from .lfm2_port import PortCache, ConvState, AttentionState
    start = base.lengths[0] if base is not None else 0
    end = start + keep
    states = []
    for index, (state, capture) in enumerate(zip(output['cache'].states, output['layers'])):
        if isinstance(state, AttentionState):
            if state.prefix_k is not None:
                return None
            if state.is_fixed_capacity:
                states.append(AttentionState(state.tail_k, state.tail_v, state.buffer, valid_len=end))
            else:
                states.append(AttentionState(state.tail_k[:, :, :end], state.tail_v[:, :, :end], state.buffer))
        elif isinstance(state, ConvState):
            previous = None if base is None else base.states[index]
            gated = capture['gated_inputs'][:keep].transpose(0, 1).unsqueeze(0)
            prefix = gated.new_zeros(1, gated.shape[1], state.window.shape[2]) if previous is None else previous.window
            states.append(ConvState(torch.cat([prefix, gated], dim=2)[:, :, -state.window.shape[2]:]))
        else:
            return None
    return PortCache(tuple(states), (end,) * len(states))


def adopt_step_cache(cache):
    """Make a truncated cache (truncate_step_cache) the one that grows: its static buffers append after its length."""
    for state in cache.states:
        buffer = getattr(state, 'buffer', None)
        if buffer is not None:
            buffer.frontier = state.length
    return cache


def validate_native_state_layout(port, block):
    """Check the entire raw profile before any mutable cached append occurs."""
    block.validate()
    if block.architecture != str(getattr(port.config, 'model_type', type(port).__name__)):
        raise ValueError('native state architecture differs from the consumer')
    if len(block.layers) != port.num_layers:
        raise ValueError('native state decoder depth disagrees with the consumer')
    if block.embeddings.shape[1] != port.embedding_weight.shape[1]:
        raise ValueError('native state embedding width disagrees with the consumer')
    if bool((block.token_ids >= port.embedding_weight.shape[0]).any()):
        raise ValueError('native state token IDs are outside the target vocabulary')
    for index, payload in enumerate(block.layers):
        if port.is_attention(index):
            attn = port.layers[index].self_attn
            if payload['kind'] != 'attention' or payload['raw_k'].shape[1:] != (attn.k_proj.out_features // attn.head_dim, attn.head_dim):
                raise ValueError('native state attention head layout disagrees with the consumer')
        elif _is_gated_delta(port, index):
            module = port.layers[index].linear_attn
            expected = payload_widths(module)
            if payload['kind'] != 'gated_delta' or any(payload[name].shape[1] != width for name, width in expected.items()):
                raise ValueError('native state gated delta payload layout disagrees with the consumer')
        elif payload['kind'] != 'finite_convolution' or payload['gated_inputs'].shape[1] != port.layers[index].conv.conv.weight.shape[0]:
            raise ValueError('native state convolution channels disagree with the consumer')


def splice_block(model, cache, block, *, checkpoint_sha256, tokenizer_fingerprint, embedding_weight_sha256, stop_gradient=False):
    """Append a verified native block with consumer-local positional encoding."""
    from .lfm2_port import PortCache, ConvState, DeltaState, append_kv
    block.validate()
    if type(stop_gradient) is not bool:
        raise ValueError('native state stop_gradient must be boolean')
    for field, expected in (('checkpoint_sha256', checkpoint_sha256),
                            ('tokenizer_fingerprint', tokenizer_fingerprint),
                            ('embedding_weight_sha256', embedding_weight_sha256)):
        if getattr(block, field) != expected:
            raise ValueError(f'native Neuralese {field} differs; re-encode text with this model before consuming it')
    port = model.port
    validate_native_state_layout(port, block)
    if block.architecture != str(getattr(port.config, 'model_type', type(port).__name__)):
        raise ValueError('native state architecture differs from the consumer')
    cache = cache or PortCache.empty(port.num_layers)
    if cache.pad is not None or len(set(cache.lengths)) != 1 or len(block.layers) != port.num_layers:
        raise ValueError('native state layer layout or cache positions disagree')
    if block.embeddings.shape[1] != port.embedding_weight.shape[1]:
        raise ValueError('native state embedding width disagrees with the consumer')
    start, count = cache.lengths[0], len(block.token_ids)
    positions = torch.arange(start, start+count, device=port.embedding_weight.device)
    states = []
    for i, payload in enumerate(block.layers):
        if stop_gradient:
            payload = {name: value.detach() if isinstance(value, torch.Tensor) else value for name, value in payload.items()}
        previous = cache.states[i]
        if port.is_attention(i):
            if payload['kind'] != 'attention':
                raise ValueError('native state attention/convolution layout disagrees with the consumer')
            raw_k = payload['raw_k'].to(device=positions.device, dtype=port.embedding_weight.dtype).transpose(0, 1)[None]
            v = payload['v'].to(device=positions.device, dtype=port.embedding_weight.dtype).transpose(0, 1)[None]
            attn = port.layers[i].self_attn
            expected_heads = attn.k_proj.out_features // attn.head_dim
            if raw_k.shape[1:] != (expected_heads, count, attn.head_dim):
                raise ValueError('native state attention head layout disagrees with the consumer')
            rotated_k = _rotate(port, raw_k, positions, i)
            if _fp32_kv_cotangents(port, raw_k):
                rotated_k, v = rotated_k.float(), v.float()
            state = append_kv(previous, rotated_k, v, static=not torch.is_grad_enabled(),
                              fixed_capacity=getattr(port, 'fixed_capacity_kv', None),
                              static_kv_buckets=getattr(port, 'static_kv_buckets', None))
        elif _is_gated_delta(port, i):
            from .native_gated_delta import replay
            module = port.layers[i].linear_attn
            values = {name: payload[name].to(device=positions.device, dtype=port.embedding_weight.dtype)
                      for name in PAYLOAD_FIELDS}
            previous = cache.states[i]
            _, conv_state, recurrent_state = replay(
                module, values,
                conv_prefix=previous.conv if isinstance(previous, DeltaState) else None,
                recurrent_state=previous.recurrent if isinstance(previous, DeltaState) else None)
            state = DeltaState(conv_state, recurrent_state)
        else:
            if payload['kind'] != 'finite_convolution':
                raise ValueError('native state attention/convolution layout disagrees with the consumer')
            from .shared_execution import convolution_state_dtype
            gated = payload['gated_inputs'].to(device=positions.device, dtype=convolution_state_dtype(port)).T[None]
            channels = port.layers[i].conv.conv.weight.shape[0]
            if gated.shape[1] != channels:
                raise ValueError('native state convolution channels disagree with the consumer')
            prefix = (gated.new_zeros(1, channels, port.conv_window) if previous is None else previous.window)
            state = ConvState(torch.cat([prefix, gated], dim=2)[:, :, -port.conv_window:])
        states.append(state)
    return cache if count == 0 else PortCache(tuple(states), (start+count,)*port.num_layers)


def concatenate_captures(chunks):
    """Join actual producing chunks; reject gaps or mixed layer layouts."""
    if not chunks:
        raise ValueError('native capture needs an actual model-layout capture chunk')
    first_nonempty = next((chunk for chunk in chunks if len(chunk['positions'])), None)
    expected = int(first_nonempty['positions'][0]) if first_nonempty is not None else 0
    for chunk in chunks:
        positions = chunk['positions']
        if not torch.equal(positions, torch.arange(expected, expected+len(positions), device=positions.device)):
            raise ValueError('native capture chunks must form one contiguous source span')
        expected += len(positions)
        if len(chunk['layers']) != len(chunks[0]['layers']):
            raise ValueError('native capture chunks have different layer counts')
    result = {name: torch.cat([chunk[name] for chunk in chunks])
              for name in ('token_ids', 'embeddings', 'positions')}
    layers = []
    for i, first in enumerate(chunks[0]['layers']):
        if any(chunk['layers'][i]['kind'] != first['kind'] for chunk in chunks):
            raise ValueError('native capture chunks have different layer kinds')
        keys = (('raw_k', 'v') if first['kind'] == 'attention' else
                ('gated_inputs',) if first['kind'] == 'finite_convolution' else
                PAYLOAD_FIELDS)
        layers.append({'kind': first['kind'], **{key: torch.cat([chunk['layers'][i][key] for chunk in chunks]) for key in keys}})
    result['layers'] = tuple(layers)
    return result


def _external_layers(port, plan, external_blocks, external_identity):
    blocks = external_blocks or {}
    if set(blocks) != set(plan.external_names):
        raise ValueError('external state names must exactly match the compiled graph contract')
    if blocks and external_identity is None:
        raise ValueError('external native state requires the explicit target model identity')
    identity_fields = {'checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256', 'architecture'}
    per_input_identity = (isinstance(external_identity, dict) and
                          set(external_identity) == set(plan.external_names) and
                          all(isinstance(value, dict) and set(value) == identity_fields for value in external_identity.values()))
    if blocks and not per_input_identity and (not isinstance(external_identity, dict) or set(external_identity) != identity_fields):
        raise ValueError('external identities must provide one exact four-field identity or exact per-input identities')
    result = []
    kinds = tuple('attention' if port.is_attention(i) else
                  'gated_delta' if _is_gated_delta(port, i) else 'finite_convolution'
                  for i in range(port.num_layers))
    for name, count in zip(plan.external_names, plan.external_sizes):
        block = blocks[name]
        identity = external_identity[name] if per_input_identity else external_identity
        block.require_native(**identity, layer_kinds=kinds)
        if block.architecture != str(getattr(port.config, 'model_type', type(port).__name__)):
            raise ValueError('external native state architecture disagrees with the target decoder')
        if len(block.token_ids) != count or len(block.layers) != port.num_layers:
            raise ValueError('external state token count or decoder depth disagrees with its graph declaration')
        if block.embeddings.shape[1] != port.embedding_weight.shape[1]:
            raise ValueError('external state embedding width disagrees with the target decoder')
        if bool((block.token_ids >= port.embedding_weight.shape[0]).any()):
            raise ValueError('external state token IDs are outside the target vocabulary')
        layers = []
        for i, payload in enumerate(block.layers):
            if port.is_attention(i):
                if payload['kind'] != 'attention':
                    raise ValueError('external state layer kind disagrees with the decoder')
                attn = port.layers[i].self_attn
                heads = attn.k_proj.out_features // attn.head_dim
                if payload['raw_k'].shape[1:] != (heads, attn.head_dim):
                    raise ValueError('external state attention head layout disagrees with the target decoder')
                layers.append(tuple(payload[key].to(device=port.embedding_weight.device, dtype=torch.float32).transpose(0, 1)[None] for key in ('raw_k', 'v')))
            elif _is_gated_delta(port, i):
                module = port.layers[i].linear_attn
                dims = payload_widths(module)
                if payload['kind'] != 'gated_delta' or any(payload[name].shape[1] != size for name, size in dims.items()):
                    raise ValueError('external state gated delta layout disagrees with the target decoder')
                layers.append(tuple(payload[name].to(device=port.embedding_weight.device,
                    dtype=port.embedding_weight.dtype)[None] for name in PAYLOAD_FIELDS))
            else:
                if payload['kind'] != 'finite_convolution':
                    raise ValueError('external state layer kind disagrees with the decoder')
                if payload['gated_inputs'].shape[1] != port.layers[i].conv.conv.weight.shape[0]:
                    raise ValueError('external state convolution channels disagree with the target decoder')
                from .shared_execution import convolution_state_dtype
                layers.append((payload['gated_inputs'].to(device=port.embedding_weight.device, dtype=convolution_state_dtype(port))[None],))
        result.append(tuple(layers))
    return tuple(result)


def channel_checkpoint(model):
    """Native channel state alongside the shared trainer's full backbone state."""
    result = {'format': 'neuralese.native-channel/2', 'marker_names': ROLE_MARKERS,
            'marker_ids': model.marker_ids, 'width': model.input_rows.shape[1],
            'sparse_row_dtype': str(model.input_rows.dtype),
            'rank': model.adapter.down.out_features,
            'native_linear_precision': getattr(model, 'native_linear_precision', 'ieee'),
            'adapter_dtype': str(model.adapter.down.weight.dtype),
            'shared_state_dtype': 'torch.float32',
            'kernel_contract': 'shared-state-fixed-native/2',
            'attention_query_alignment': 128,
            'attention_delta': 'fixed-fp32-row/1',
            'attention_auxiliary': 'raw-log2-lse',
            'architecture': str(getattr(model.port.config, 'model_type', type(model.port).__name__)),
            'input_rows': model.input_rows.detach().clone(),
            'output_rows': None if model.tied else model.output_rows.detach().clone(),
            'adapter': {name: value.detach().clone() for name, value in model.adapter.state_dict().items()}}
    if model.token_override_ids:
        result.update(token_override_ids=model.token_override_ids,
            token_override_dtype=str(model.extra_input_rows.dtype),
            extra_input_rows=model.extra_input_rows.detach().clone(),
            extra_output_rows=None if model.tied else model.extra_output_rows.detach().clone())
    execution = getattr(model, 'native_norm_execution', 'source-v1')
    if execution != 'source-v1':
        result['native_norm_execution'] = execution
    shared_execution=getattr(model,'native_shared_execution','source-v1')
    if shared_execution!='source-v1':
        result['native_shared_execution']=shared_execution
    attention_mode = getattr(model, 'native_attention_precision', 'ieee')
    if attention_mode != 'ieee':
        result['native_attention_precision'] = attention_mode
    rows = getattr(model, 'operator_rows', None)
    if rows is not None:
        # Learned Neuralese operator rows (model/learned_operators.py) with their exact token bindings.
        result['learned_operators'] = {'bindings': rows.binding_document(),
            'state': {name: value.detach().clone() for name, value in rows.state_dict().items()}}
    return result


def restore_channel_checkpoint(model, state):
    """Restore an exact native channel; legacy projections are never substituted."""
    expected = channel_checkpoint(model)
    for key in ('format', 'marker_names', 'marker_ids', 'width', 'rank', 'adapter_dtype',
                'shared_state_dtype', 'kernel_contract', 'attention_query_alignment',
                'attention_delta', 'attention_auxiliary', 'architecture'):
        actual = tuple(state[key]) if key in ('marker_names', 'marker_ids') else state[key]
        if actual != expected[key]:
            raise ValueError(f'native channel checkpoint {key} differs from this model')
    if state.get('native_linear_precision', 'ieee') != expected['native_linear_precision']:
        raise ValueError('native channel checkpoint native_linear_precision differs from this model')
    if state.get('native_norm_execution', 'source-v1') != expected.get('native_norm_execution', 'source-v1'):
        raise ValueError('native channel checkpoint native_norm_execution differs from this model')
    # Earlier stable diagnostics declared this in model_config only. New
    # interfaces repeat it so independent interface/config disagreement rejects.
    if state.get('native_shared_execution',expected.get('native_shared_execution','source-v1'))!=expected.get('native_shared_execution','source-v1'):
        raise ValueError('native channel checkpoint native_shared_execution differs from this model')
    if state.get('native_attention_precision', 'ieee') != expected.get('native_attention_precision', 'ieee'):
        raise ValueError('native channel checkpoint native_attention_precision differs from this model')
    if tuple(state.get('token_override_ids', ())) != model.token_override_ids:
        raise ValueError('native channel checkpoint sparse token IDs differ')
    if model.token_override_ids and (state['extra_output_rows'] is None) != model.tied:
        raise ValueError('native sparse token checkpoint tied-head contract differs')
    if model.token_override_ids:
        if state.get('token_override_dtype', expected['token_override_dtype']) != expected['token_override_dtype']:
            raise ValueError('native sparse token checkpoint declared dtype differs')
        for name in ('extra_input_rows',) + (() if model.tied else ('extra_output_rows',)):
            saved, target = state.get(name), getattr(model, name)
            if not isinstance(saved, torch.Tensor) or saved.shape != target.shape or saved.dtype != target.dtype:
                raise ValueError('native sparse token checkpoint shape/dtype differs: ' + name)
    if (state['output_rows'] is None) != model.tied:
        raise ValueError('native channel checkpoint tied-head contract differs')
    if state.get('sparse_row_dtype', expected['sparse_row_dtype']) != expected['sparse_row_dtype']:
        raise ValueError('native sparse role checkpoint declared dtype differs')
    for name in ('input_rows',) + (() if model.tied else ('output_rows',)):
        saved, target = state.get(name), getattr(model, name)
        if not isinstance(saved, torch.Tensor) or saved.shape != target.shape or saved.dtype != target.dtype:
            raise ValueError('native sparse role checkpoint shape/dtype differs: ' + name)
    with torch.no_grad():
        model.input_rows.copy_(state['input_rows'])
        if not model.tied:
            model.output_rows.copy_(state['output_rows'])
        if model.token_override_ids:
            model.extra_input_rows.copy_(state['extra_input_rows'])
            if not model.tied:model.extra_output_rows.copy_(state['extra_output_rows'])
        model.adapter.load_state_dict(state['adapter'], strict=True)
    operators = state.get('learned_operators')
    if operators is not None:
        from .learned_operators import OperatorRows, registry_sha256
        bindings = operators['bindings']['operators']
        if operators['bindings'].get('registry_sha256') != registry_sha256(bindings):
            raise ValueError('native checkpoint operator rows were saved under a different operator registry')
        rows = OperatorRows(bindings, model.port.embedding_weight.shape[1],
                            dtype=next(iter(operators['state'].values())).dtype, device=model.input_rows.device)
        rows.load_state_dict(operators['state'], strict=True)
        model.operator_rows = rows
    elif getattr(model, 'operator_rows', None) is not None:
        raise ValueError('native channel checkpoint lacks the operator rows this model carries')
    return model


# Head logits leave the head GEMM in FP32 in inference (``logits``); NATLANG_HEAD_LOGITS=bf16 opts out (the learner's
# head reads the same switch, train/lfm3_fast.HEAD_LOGITS_FP32).
HEAD_LOGITS_FP32 = os.environ.get('NATLANG_HEAD_LOGITS', 'fp32') != 'bf16'


def _linear_weight(x, weight, *, precision="ieee", force_invariant=False, output_dtype=None):
    from ..common.native_higher_order import active_reference_arithmetic,reference_linear
    if active_reference_arithmetic() is not None:
        return reference_linear(x,weight)
    if x.is_cuda and x.dtype in (torch.float32, torch.bfloat16):
        from ..maple.fused_moe import invariant_linear
        shape = x.shape
        return invariant_linear(x.reshape(-1, shape[-1]), weight, precision=precision,
                                allow_plain_fastpath=not force_invariant,
                                output_dtype=output_dtype).reshape(*shape[:-1], weight.shape[0])
    if precision != "ieee" and x.dtype == torch.float32:
        raise ValueError("selected native linear arithmetic requires CUDA")
    return F.linear(x, weight)


def _linear(module, x):
    if hasattr(module, 'native_fixed_forward'):
        return module.native_fixed_forward(x)
    # Preserve custom adapter/quantization forwards rather than bypassing them.
    if type(module) is not nn.Linear:
        return module(x)
    weight = module.weight
    if 'native_precision_key' in module.__dict__ or module.__dict__.get('native_precision_input') is not None:
        from ..maple.ternary import linear_precision, linear_precision_output
        out = linear_precision_output(module, x)
        if out is not None:
            return out
        x, weight = linear_precision(module, x)
    out = _linear_weight(x, weight, precision=getattr(module, "native_linear_precision", "ieee"),
                         force_invariant=getattr(module, '_native_projection_force_invariant', False))
    return out if module.bias is None else out + module.bias


@dataclass(frozen=True)
class AttentionLayout:
    query_positions: tuple[int, ...]
    key_count: int

    @property
    def token_count(self):
        return len(self.query_positions)

    @property
    def slot_sources(self):
        return range(self.key_count)

    def bounds(self, device, window=None):
        ends = torch.tensor(self.query_positions, device=device)
        starts = torch.zeros_like(ends)
        if window is not None:
            starts = (ends-window+1).clamp(min=0)
        return starts, ends

    def attention_mask(self, device, window=None):
        starts, ends = self.bounds(device, window)
        keys = torch.arange(self.key_count, device=device)
        return ((keys[None] >= starts[:, None]) & (keys[None] <= ends[:, None]))[None, None]


def native_flex_options(options):
    return {**options, 'PRESCALE_QK': False, 'ROWS_GUARANTEED_SAFE': False,
            'BLOCKS_ARE_CONTIGUOUS': False, 'WRITE_DQ': True,
            'OUTPUT_LOGSUMEXP': True, 'OUTPUT_MAX': False}


def _flex_entry(q, k, v, *, block_mask, scale, kernel_options):
    # Preserve the backend raw log2 LSE without an extra scaled public-wrapper
    # graph. The fixed per-row delta lowering below supplies the actual
    # arithmetic invariant; auxiliary-output routing alone is insufficient.
    from torch.nn.attention.flex_attention import flex_attention_hop, _identity
    for tensor in (q, k, v):
        torch._dynamo.mark_static(tensor, -3)
        torch._dynamo.mark_static(tensor, -1)
    options = native_flex_options(kernel_options)
    out, lse, _ = flex_attention_hop(q, k, v, _identity, block_mask.as_tuple(), scale, options)
    return out, lse


def native_attention_layout(tensor):
    strides = tensor.stride()
    order = tuple(sorted(range(tensor.ndim), key=lambda i: strides[i]))
    # Distinguish fixed-capacity allocations, not every decode length.
    capacity_stride = (strides[1] if strides[2] == tensor.shape[-1]
                       and strides[1] != tensor.shape[2]*tensor.shape[-1] else 0)
    return order, capacity_stride


def compile_native_attention_contract(cache, entry, key):
    import hashlib
    import types
    if key not in cache:
        name = entry.__name__ + '_' + hashlib.sha256(repr(key).encode()).hexdigest()[:16]
        code = entry.__code__.replace(co_name=name, co_qualname=name)
        function = types.FunctionType(code, entry.__globals__, name, entry.__defaults__, entry.__closure__)
        cache[key] = torch.compile(function, dynamic=True, fullgraph=True)
    return cache[key]


def _compiled_flex(q, k, v, scale, *, precision='ieee'):
    """Separate actual kernel contracts; never silently fall back to dense math.

    Dynamo's per-code-object specialization limit otherwise mixes architectures,
    precisions and cache layouts until an unfused O(T²) implementation replaces
    native attention. Query/context lengths stay dynamic within each contract.
    """
    from ..common.native_attention_delta import install_native_delta_lowering
    install_native_delta_lowering()
    # Autograd prunes different Q/K/V adjoints for different selected adapter
    # targets. These are real compiled contracts, not dynamic sequence lengths.
    # Inference tensors and global grad/inference scopes have separate guards.
    key = (precision, q.dtype, k.dtype, v.dtype, q.shape[0], q.shape[1], k.shape[1], q.shape[-1], v.shape[-1],
           scale, native_attention_layout(q), native_attention_layout(k), native_attention_layout(v), torch.is_grad_enabled(), torch.is_inference_mode_enabled(),
           tuple((tensor.requires_grad, tensor.is_inference()) for tensor in (q, k, v)),
           # Dynamo guards on the process-wide intra-op thread count. Since
           # this cache owns compiled code objects across calls, keep that
           # global specialization in the contract key instead of consuming
           # the same code object's bounded recompile cache when a host
           # changes its thread pool.
           torch.get_num_threads())
    return compile_native_attention_contract(_flex, _flex_entry, key)


@dataclass(frozen=True)
class QueryWorkspace:
    """Attention-only rows with invocation-local 128-row tile origins."""
    starts: tuple[int, ...]
    ends: tuple[int, ...]
    key_count: int

    @property
    def token_count(self):
        return len(self.starts)

    @property
    def slot_sources(self):
        return range(self.key_count)

    def bounds(self, device, window=None):
        starts = torch.tensor(self.starts, device=device)
        ends = torch.tensor(self.ends, device=device)
        if window is not None:
            starts = torch.maximum(starts, ends-window+1)
        return starts, ends


def query_workspace(plan):
    """Match native cached query reduction origins without padding the model.

    Padding rows use zero Q, attend one finite key in their own invocation and
    have zero output adjoints after the physical-row gather. This avoids empty
    softmax rows and does not expand sparse geometry across unrelated calls.
    """
    starts, ends, physical_rows = [], [], []
    for node, offset, key_start in zip(plan.invocations, plan.offsets, plan.slot_offsets):
        count = len(node.token_ids)
        if not count:
            continue
        physical_rows.extend(range(len(starts), len(starts)+count))
        starts.extend([key_start]*count)
        node_ends = [key_start+position for position in plan.own_positions[offset:offset+count]]
        ends.extend(node_ends)
        padding = (-count) % 128
        # Use the last query's current key for dummy rows. A shared global
        # dummy key would make conservative block geometry span the whole DAG.
        starts.extend([node_ends[-1]]*padding)
        ends.extend([node_ends[-1]]*padding)
    return QueryWorkspace(tuple(starts), tuple(ends), len(plan.slot_sources)), tuple(physical_rows)
