"""Port backbones for Qwen3-family decoders (Qwen3 and Maple use attention; Qwen3.5 uses hybrid attention/DeltaNet).

Same interface as the LFM2 ``PortBackbone`` (embed, logits, run_layers over a layer range with a ``PortCache``,
forward_embeds with a cutoff), so the shared trainer, heads and server use the same mechanisms. Qwen3 and Maple use
attention layers; Qwen3.5 dispatches each configured full/sliding-attention or linear-attention layer; LFM3
(``lfm3_port.Lfm3PortBackbone``) adds gated short-convolution layers, a per-head output gate and sandwich norms, all
declared forms of this shared runner (``attention_gate``, ``sandwich_norm``, ``conv`` layer types). The output
head may be untied (then the two Neuralese markers get their own trainable output rows), and the Qwen marker IDs
remain unused vocabulary rows shared by Maple and Qwen3.
"""

from __future__ import annotations

import torch
import torch.nn.functional as F
from torch import nn

from .lfm2_port import (AttentionState, ConvState, DeltaState, ControlTokens, PortBackbone, PortCache,
                        _attend_static_kv, _left_pad_mask, append_kv, attention_query, gate_attention_output,
                        short_convolution)
from .layer_staging import staged_layers
from ..common.profiling import scope as profile_scope

# Unused rows of the shared Qwen3/Maple vocabulary (151,669..151,935 have no token): the marker IDs are the same
# in every model of the shared Neuralese space (MAPLE_QWEN_JOINT §1).
QWEN_OPEN_ID = 151669
QWEN_CLOSE_ID = 151670


def qwen_controls(tokenizer=None) -> ControlTokens:
    if tokenizer is not None:
        taken = set(tokenizer.get_vocab().values())
        if QWEN_OPEN_ID in taken or QWEN_CLOSE_ID in taken:
            raise ValueError("the Neuralese marker rows are assigned tokens in this tokenizer")
    return ControlTokens(open_id=QWEN_OPEN_ID, close_id=QWEN_CLOSE_ID)


# Mellum 2.x has no unused vocabulary rows: its markers are two spare added tokens (never produced by its tokenizer
# from ordinary text, so they cannot collide with content).
MELLUM_MARKERS = ("<|extra_token_7|>", "<|extra_token_8|>")


def family_controls(model, tokenizer=None) -> ControlTokens:
    """The Neuralese markers of a Maple-family backbone: Qwen/Maple unused rows, or Mellum's spare added tokens."""
    if getattr(model.config, "model_type", "maple") == "mellum":
        if tokenizer is None:
            raise ValueError("Mellum markers are resolved through its tokenizer")
        vocab = tokenizer.get_vocab()
        if any(m not in vocab for m in MELLUM_MARKERS):
            raise ValueError("tokenizer lacks the Mellum Neuralese marker tokens")
        return ControlTokens(open_id=vocab[MELLUM_MARKERS[0]], close_id=vocab[MELLUM_MARKERS[1]])
    return qwen_controls(tokenizer)


def load_qwen_backbone(path: str, dtype=torch.bfloat16, device="cpu"):
    from transformers import AutoConfig, AutoModelForCausalLM, AutoModelForImageTextToText, AutoTokenizer

    config = AutoConfig.from_pretrained(path, trust_remote_code=False)
    model_class = AutoModelForImageTextToText if config.model_type == 'qwen3_5' else AutoModelForCausalLM
    model = model_class.from_pretrained(path, config=config, dtype=dtype, device_map="cpu", trust_remote_code=False)
    tokenizer = AutoTokenizer.from_pretrained(path)
    model.to(device).eval()
    for parameter in model.parameters():
        parameter.requires_grad_(False)
    return model, tokenizer


class QwenPortBackbone(PortBackbone):
    """A frozen Qwen-family text decoder run layer range by layer range, plus trainable marker rows."""

    attention_checkpoint_prefixes = False

    def __init__(self, hf_model, controls: ControlTokens | None = None, noise: float = 0.02, seed: int = 0,
                 fast: bool = True, markers: bool = True):
        nn.Module.__init__(self)
        self.fast = fast
        # Training memory controls shared with the LFM2 port (set by the trainers): per-layer activation checkpointing
        # and token-chunked feed-forward. Both are exact; checkpointing trades recomputation for activation memory.
        self.checkpoint_layers = False
        self.checkpoint_preserve_rng = True
        self.ffn_chunk_tokens = 0
        self.conv_kernel = None
        self.hf = hf_model
        self.architecture = getattr(hf_model.config, 'model_type', '')
        text_model = getattr(getattr(hf_model, 'model', None), 'language_model', None) or hf_model.model
        source_config = text_model.config
        # Preserve the checkpoint's public architecture identity while port
        # geometry comes from the nested language model.
        self.config = source_config
        if self.architecture == 'qwen3_5':
            import copy
            self.config = copy.copy(source_config)
            self.config.model_type = 'qwen3_5'
            self.attention_gate = 'q_proj_elementwise'
        self.controls = controls or qwen_controls()
        self.num_layers = self.config.num_hidden_layers
        self.layer_types = list(getattr(self.config, "layer_types", None) or ["full_attention"] * self.num_layers)
        self.conv_window = 0
        self.tied = self.output_weight is self.embedding_weight
        if not markers:  # a plain stack runner (no Neuralese markers): embed/logits are not used
            return
        self.control_rows = nn.Parameter(self._marker_rows(self.embedding_weight, noise, seed))
        if not self.tied:
            self.control_head_rows = nn.Parameter(self._marker_rows(self.output_weight, noise, seed + 1))

    @staticmethod
    def _marker_rows(table: torch.Tensor, noise: float, seed: int) -> torch.Tensor:
        generator = torch.Generator().manual_seed(seed)
        mean = table.detach().float().mean(0).cpu()
        rows = mean + noise * torch.randn(2, table.shape[1], generator=generator)
        target_rms = table.detach().float().pow(2).mean(-1).sqrt().mean().cpu()
        rows = rows * (target_rms / rows.pow(2).mean(-1, keepdim=True).sqrt())
        return rows.to(device=table.device, dtype=table.dtype)

    @property
    def text(self):
        """Resolve the nested text stack without registering a second module alias."""
        return getattr(getattr(self.hf, 'model', None), 'language_model', None) or self.hf.model

    @property
    def embedding_weight(self) -> torch.Tensor:
        return self.text.embed_tokens.weight

    @property
    def output_weight(self) -> torch.Tensor:
        return self.hf.get_output_embeddings().weight

    @property
    def final_norm_weight(self) -> torch.Tensor:
        return self.text.norm.weight

    @property
    def norm_eps(self) -> float:
        return float(self.config.rms_norm_eps)

    @property
    def layers(self):
        return self.text.layers

    def is_attention(self, layer: int) -> bool:
        return self.layer_types[layer] in ('full_attention', 'sliding_attention')

    def window(self, layer: int) -> int | None:
        if self.layer_types[layer] == "sliding_attention":
            return int(self.config.sliding_window)
        return None

    def final_norm(self, h: torch.Tensor) -> torch.Tensor:
        return self.text.norm(h)

    def _operator_norm(self, layer, h: torch.Tensor) -> torch.Tensor:
        return layer.input_layernorm(h)

    def _state_from_fields(self, layer: int, tensors):
        """A layer's cache state rebuilt from its checkpointed tensor fields."""
        kind = self.layer_types[layer]
        if kind == 'linear_attention':
            return DeltaState(*tensors)
        if kind == 'conv':
            return ConvState(*tensors)
        return AttentionState.from_fields(tensors)

    def _rope(self, h, positions):
        if self.architecture == 'qwen3_5':
            return self.text.rotary_emb(h, positions[None].expand(3, -1, -1))
        return self.text.rotary_emb(h, position_ids=positions)

    def _apply_rope(self, layer: int, q, k, cos, sin):
        if self.architecture == 'qwen3_5':
            cos, sin = cos.unsqueeze(1), sin.unsqueeze(1)
            rotary_dim = cos.shape[-1]
            def rotate_half(value):
                half = value.shape[-1] // 2
                return torch.cat((-value[..., half:], value[..., :half]), dim=-1)
            def apply_partial(value):
                rotary, remainder = value[..., :rotary_dim], value[..., rotary_dim:]
                return torch.cat((rotary * cos + rotate_half(rotary) * sin, remainder), dim=-1)
            return apply_partial(q), apply_partial(k)

        from transformers.models.qwen3.modeling_qwen3 import apply_rotary_pos_emb
        return apply_rotary_pos_emb(q, k, cos, sin)

    def logits(self, h_final: torch.Tensor) -> torch.Tensor:
        normed = self.final_norm(h_final)
        from .readout_storage import readout_weight
        logits = (normed @ readout_weight(self, self.output_weight, normed.dtype).t()).clone()
        if not hasattr(self, 'control_rows'):
            return logits
        rows = (self.control_rows if self.tied else self.control_head_rows).to(normed.dtype)
        logits[..., self.controls.open_id] = normed @ rows[0]
        logits[..., self.controls.close_id] = normed @ rows[1]
        return logits

    @staged_layers
    def run_layers(self, h, layers, cache, positions=None, padding=None, left_pad=None, _checkpoint_layer=False):
        if self.checkpoint_layers and torch.is_grad_enabled() and not _checkpoint_layer:
            return self._run_checkpointed(h, layers, cache, positions, padding, left_pad)
        states, lengths = list(cache.states), list(cache.lengths)
        batch, steps, _ = h.shape
        start = lengths[layers.start] if len(layers) else 0
        if any(lengths[i] != start for i in layers):
            raise ValueError("layers in one range must have processed the same number of positions")
        pad = cache.pad if cache.pad is not None else left_pad
        pad_offsets = cache.pad_offsets
        if pad is not None and pad_offsets is None:
            pad_offsets = tuple(pad.detach().cpu().tolist())
        if left_pad is not None and cache.pad is not None and left_pad is not cache.pad and not torch.equal(left_pad, cache.pad):
            raise ValueError("left_pad disagrees with the cache")
        if pad is not None and padding is not None:
            raise ValueError("left and right padding cannot be combined")
        fixed_kv = getattr(self, 'fixed_capacity_kv', None)
        kv_buckets = getattr(self, 'static_kv_buckets', None)
        use_static_pos = bool(fixed_kv) if fixed_kv is not None else (h.device.type == 'tpu')
        if positions is None:
            if use_static_pos:
                positions = (torch.arange(steps, device=h.device) + torch.tensor(
                    start, dtype=torch.long, device=h.device
                )).unsqueeze(0).expand(batch, -1)
            else:
                positions = torch.arange(start, start + steps, device=h.device).unsqueeze(0).expand(batch, -1)
            if pad is not None:
                positions = (positions - pad[:, None]).clamp(min=0)
        chunk_real = None
        if pad is not None:
            # [B, T]: 1 where this chunk's position is a real (non-pad) token (masks short-convolution inputs).
            if use_static_pos:
                phys = torch.arange(steps, device=h.device) + torch.tensor(start, dtype=torch.long, device=h.device)
                chunk_real = phys[None] >= pad[:, None]
            else:
                chunk_real = torch.arange(start, start + steps, device=h.device)[None] >= pad[:, None]
        cos, sin = self._rope(h, positions)
        for i in layers:
            layer = self.layers[i]
            if self.layer_types[i] == 'conv':
                out, states[i] = short_convolution(self, layer.conv, self._operator_norm(layer, h), states[i],
                                                   padding, chunk_real)
                h = self._operator_residual(layer, h, out)
                h = self._feed_forward(layer, h)
                lengths[i] = start + steps
                continue
            if self.layer_types[i] == 'linear_attention':
                from .native_gated_delta import PAYLOAD_FIELDS, project_inputs, replay
                module = layer.linear_attn
                x = layer.input_layernorm(h)
                valid = torch.ones((batch, steps), device=h.device, dtype=torch.bool)
                if pad is not None:
                    physical = torch.arange(start, start + steps, device=h.device)
                    valid = valid & (physical[None, :] >= pad[:, None])
                if padding is not None:
                    if padding.shape != valid.shape:
                        raise ValueError('right-padding mask must match the current input span')
                    valid = valid & padding.to(device=h.device, dtype=torch.bool)
                x = (x * valid[:, :, None].to(x.dtype)).to(x.dtype)
                projected = project_inputs(module, x, lambda linear, value: linear(value))
                payload = dict(zip(PAYLOAD_FIELDS, projected))
                previous = states[i]
                out, conv_state, recurrent_state = replay(
                    module, payload,
                    conv_prefix=previous.conv if isinstance(previous, DeltaState) else None,
                    recurrent_state=previous.recurrent if isinstance(previous, DeltaState) else None)
                states[i] = DeltaState(conv_state, recurrent_state)
                h = h + out
                h = self._feed_forward(layer, h)
                lengths[i] = start + steps
                continue
            attn = layer.self_attn
            hd = attn.head_dim
            attention_scope = profile_scope("attention")
            attention_scope.__enter__()
            x = self._operator_norm(layer, h)
            gate = None
            tables = self._fused_rope_tables(i, attn, x, cos, sin)
            if tables is not None:  # maple/rope_kernels.py: q/k norm + rotary + head-major layout in one kernel
                from ..maple.rope_kernels import qk_norm_rope
                q, k = attn.q_proj(x), attn.k_proj(x)  # the projections stay in the attention scope
                with profile_scope("norm"):
                    q = qk_norm_rope(q, attn.q_norm.gain(), *tables, attn.q_proj.out_features // hd, attn.q_norm.eps)
                    k = qk_norm_rope(k, attn.k_norm.gain(), *tables, attn.k_proj.out_features // hd, attn.k_norm.eps)
                v = attn.v_proj(x).view(batch, steps, -1, hd).transpose(1, 2)
            else:
                q_projection, gate = attention_query(self, attn, x)
                q = attn.q_norm(q_projection).transpose(1, 2)
                k = attn.k_norm(attn.k_proj(x).view(batch, steps, -1, hd)).transpose(1, 2)
                v = attn.v_proj(x).view(batch, steps, -1, hd).transpose(1, 2)
                q, k = self._apply_rope(i, q, k, cos, sin)
            prev = states[i]
            if self.fast:
                state = append_kv(prev, k, v, static=not torch.is_grad_enabled(),
                                  fixed_capacity=fixed_kv, static_kv_buckets=kv_buckets)
            else:
                state = AttentionState(k, v) if prev is None else AttentionState(
                    torch.cat([prev.k, k], 2), torch.cat([prev.v, v], 2))
            window = self.window(i)
            total = state.length
            sdpa_scope = profile_scope("attention.sdpa")
            sdpa_scope.__enter__()
            if state.is_fixed_capacity:
                out = _attend_static_kv(attn, q, state.static_k, state.static_v, steps, total,
                                        window=window, padding=padding, pad=pad)
            elif window is not None and total > window and pad is None and padding is None:
                out = _attend_window(attn, q, state.k, state.v, steps, window)
            elif window is not None and total > window:
                mask = _window_mask(steps, total, window, h.device)[None, None].expand(batch, 1, steps, total)
                if pad is not None:
                    mask = mask & _left_pad_mask(pad, steps, total, h.device)
                if padding is not None:
                    mask = mask & _right_pad_keys(padding, steps, total)
                    mask = mask | torch.eye(total, device=h.device, dtype=torch.bool)[None, None, total - steps:]
                out = F.scaled_dot_product_attention(q, state.k, state.v, attn_mask=mask, scale=attn.scaling,
                                                     enable_gqa=True)
            else:
                out = self._attend_fast(attn, q, state.k, state.v, steps, prev is None, padding, pad, pad_offsets)
            sdpa_scope.__exit__(None, None, None)
            states[i] = state
            # Declared output gate (Qwen3.5 per element, LFM3 per head) before the output projection.
            out = gate_attention_output(self, out.transpose(1, 2).reshape(batch, steps, -1), gate, hd)
            h = self._operator_residual(layer, h, attn.o_proj(out))
            attention_scope.__exit__(None, None, None)
            with profile_scope("moe"):
                h = self._feed_forward(layer, h)
            lengths[i] = start + steps
        return h, PortCache(tuple(states), tuple(lengths), pad, pad_offsets)


    def _fused_rope_tables(self, layer: int, attn, x, cos, sin):
        """(cos, sin) of this layer when its q/k norm and rotary can run as one fused kernel, else None."""
        if self.architecture == 'qwen3_5':
            return None
        return None

    def _feed_forward(self, layer, h):
        """Residual feed-forward, in token chunks when `ffn_chunk_tokens` is set (token-local, so exact): bounds the
        expanded-width and expert-dispatch temporaries of long sequences."""
        from .native_gradient_partitions import token_local_chunks
        return token_local_chunks(h, self.ffn_chunk_tokens,
            lambda part: part + layer.mlp(layer.post_attention_layernorm(part)), cpu_rowwise=True)

    def _run_checkpointed(self, h, layers, cache, positions, padding, left_pad):
        """`run_layers` with each layer under activation checkpointing (as the LFM2 port): only the layer's own
        cache tensors enter the checkpoint, and the updated state is returned as tensors, never a captured cache."""
        from torch.utils.checkpoint import checkpoint

        pad = cache.pad if cache.pad is not None else left_pad
        pad_offsets = cache.pad_offsets
        if pad is not None and pad_offsets is None:
            pad_offsets = tuple(pad.detach().cpu().tolist())
        # Selective checkpointing (plans/COREWEAVE_HARDWARE_OPTIMIZATION.md): the top `uncheckpointed_layers` layers keep
        # their activations when the device has room, saving their recompute; the math is the same.
        keep_from = self.num_layers - int(getattr(self, 'uncheckpointed_layers', 0) or 0)
        for i in layers:
            if i >= keep_from:
                h, cache = self.run_layers(h, range(i, i + 1), cache, positions=positions, padding=padding,
                                           left_pad=left_pad, _checkpoint_layer=True)
                continue
            previous = cache.states[i]
            fields = () if previous is None else previous.fields()
            start, size = cache.lengths[i], self.num_layers

            def run_one(value, pos, padding_arg, left_pad_arg, pad_arg, *tensors, index=i, start=start, size=size):
                states, lengths = [None] * size, [0] * size
                if tensors:
                    states[index] = self._state_from_fields(index, tensors)
                lengths[index] = start
                single = PortCache(tuple(states), tuple(lengths), pad_arg, pad_offsets)
                output, updated = self.run_layers(value, range(index, index + 1), single, positions=pos,
                                                  padding=padding_arg, left_pad=left_pad_arg, _checkpoint_layer=True)
                return (output, *updated.states[index].fields())

            from .native_adapters import capture_native_checkpoint_execution
            run_one = capture_native_checkpoint_execution(run_one)
            h, *updated = checkpoint(run_one, h, positions, padding, left_pad, cache.pad, *fields,
                                     use_reentrant=False, preserve_rng_state=self.checkpoint_preserve_rng)
            states, lengths = list(cache.states), list(cache.lengths)
            states[i] = self._state_from_fields(i, updated)
            lengths[i] = start + h.shape[1]
            cache = PortCache(tuple(states), tuple(lengths), pad, pad_offsets)
        return h, cache



_FLEX = {}


def _flex_window(attn, q, k, v, window: int) -> torch.Tensor:
    """Sliding-window causal attention of a fresh sequence (keys = queries) as one FlexAttention call: a block-sparse
    Triton kernel forward and backward with native GQA and the window as a block mask (keys at distance < window, the
    query itself included: `_window_mask`), including a cached prefix. 7.6x faster forward+backward than the banded SDPA blocks on the GB10
    (their masked memory-efficient backward; plans/neuralese/TRAINING_SPEED_20261012.md). Compiled once with dynamic
    shapes; block masks are cached per (length, window)."""
    from torch.nn.attention.flex_attention import create_block_mask, flex_attention

    if "kernel" not in _FLEX:
        _FLEX["kernel"] = torch.compile(flex_attention, dynamic=True)
    steps = q.shape[2]
    total, start = k.shape[2], k.shape[2] - steps
    key = (steps, total, window, q.device)
    masks = _FLEX.setdefault("masks", {})
    if key not in masks:
        def in_window(b, h, query, key_index):
            distance = query + start - key_index
            return (distance >= 0) & (distance < window)
        if len(masks) >= 64:
            masks.pop(next(iter(masks)))
        masks[key] = create_block_mask(in_window, None, None, steps, total, device=q.device)
    from ..common.attention_backend import flex_kernel_options
    return _FLEX["kernel"](q, k, v, block_mask=masks[key], scale=attn.scaling, enable_gqa=True,
                           kernel_options=flex_kernel_options(float32=q.dtype == torch.float32, query_tokens=q.shape[2]))


def _flex_enabled(q, k) -> bool:
    import os
    return (q.is_cuda and q.dtype in (torch.bfloat16, torch.float16)
            and os.environ.get("NATLANG_FLEX_WINDOW", "1") != "0")


def _attend_window(attn, q, k, v, steps: int, window: int) -> torch.Tensor:
    """Sliding-window causal attention without padding, banded: each block of `window` queries attends to its own
    keys only (at most 2 * window - 1), so the cost is linear in length rather than a masked full T x total. One query
    needs no mask at all (its keys are exactly the last `window`), which keeps decoding on the fast SDPA kernels; a
    block passes a small band mask with the key heads expanded, since a mask with GQA would fall back to SDPA's math
    backend. Same result as the explicit `_window_mask` path."""
    if steps > 1 and _flex_enabled(q, k):
        return _flex_window(attn, q, k, v, window)
    total = k.shape[2]
    start = total - steps
    repeats = q.shape[1] // k.shape[1]
    outputs = []
    for first in range(0, steps, window):
        last = min(steps, first + window)
        query_start = start + first
        key_start = max(0, query_start - window + 1)
        qq = q[:, :, first:last]
        kk, vv = k[:, :, key_start:start + last], v[:, :, key_start:start + last]
        if last - first == 1:
            outputs.append(F.scaled_dot_product_attention(qq, kk, vv, scale=attn.scaling, enable_gqa=True))
            continue
        query_index = torch.arange(query_start, start + last, device=q.device)
        key_index = torch.arange(key_start, start + last, device=q.device)
        distance = query_index[:, None] - key_index[None, :]
        mask = (distance >= 0) & (distance < window)
        outputs.append(F.scaled_dot_product_attention(qq, kk.repeat_interleave(repeats, 1),
                                                      vv.repeat_interleave(repeats, 1), attn_mask=mask,
                                                      scale=attn.scaling))
    return outputs[0] if len(outputs) == 1 else torch.cat(outputs, 2)


def _window_mask(steps: int, total: int, window: int, device) -> torch.Tensor:
    """[T, total]: causal and at most ``window`` positions back (the query itself included)."""
    key_index = torch.arange(total, device=device)
    query_index = torch.arange(total - steps, total, device=device)
    distance = query_index[:, None] - key_index[None, :]
    return (distance >= 0) & (distance < window)


def _right_pad_keys(padding: torch.Tensor, steps: int, total: int) -> torch.Tensor:
    key_valid = torch.ones(padding.shape[0], total, dtype=torch.bool, device=padding.device)
    key_valid[:, total - steps:] = padding.bool()
    return key_valid[:, None, None, :]
