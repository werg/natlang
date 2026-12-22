"""General-training joint compiler hook for ``exp0_sft.py`` / Expert Iteration.

Allows the prompt-compression compiler to train **jointly** alongside the live LFM3 LoRA backbone on the full
general SFT / Expert Iteration chain stream (instead of a tiny offline slice against a frozen base), with
configurable ``site_drop_prob`` so the base model stays 100% fluent on both compiled (compressed) and raw
unstripped prompts.

Mechanism:
  1. ``detect_header_token_span(token_ids, tokenizer)`` locates the exact token span ``(start, end)`` of the
     repeated Natlang call-site header (``You are inside this call: ...\n\nInstructions:\n...``) inside any
     rendered SFT chain prompt.
  2. With probability ``1 - site_drop_prob``, ``GeneralPromptBottleneck`` compresses those ``N = end - start``
     header token embeddings (+ optional same-site support-trace summary embeddings) into ``K = min(compressed_tokens, N)``
     latent prompt-replacement embeddings, replacing the ``N`` header positions in ``inputs_embeds`` (saving ``N - K``
     tokens per call!) and shifting downstream target positions by ``-(N - K)``. (Subspace adapter modulation is NOT
     applied during ``backward_compiled_items``; use ``run_t2.py --subspace-components K`` for subspace adapter
     compilation, and keep ``subspace_components=0`` here.)
  3. Gradients from the target NLL flow jointly into BOTH ``GeneralPromptBottleneck`` (FP32) AND the live LFM3
     LoRA backbone, co-adapting the decoder to read compact compiled headers natively.
  4. With probability ``site_drop_prob``, the chain stays in the normal unstripped SFT batch unchanged.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from pathlib import Path
import random
from typing import Any, Mapping, Sequence

import numpy as np
import torch
from torch import nn
import torch.nn.functional as F

from .compiled_site import (
    HEADER_OPEN,
    HEADER_STOPS,
    sinusoidal_positional_encoding,
    split_compositional_header,
)

HOOK_SCHEMA = 'natlang.compiler.general-train-hook/1'
SEGMENT_SIGNATURE = 0
SEGMENT_BODY = 1
_BODY_MARKERS = ('\n\nInstructions:', '\nInstructions:')


def _find_subseq_ids(haystack: list[int], needle: list[int], start: int = 0) -> int:
    if not needle or len(needle) > len(haystack) - start:
        return -1
    first = needle[0]
    m = len(needle)
    for i in range(start, len(haystack) - m + 1):
        if haystack[i] == first and haystack[i : i + m] == needle:
            return i
    return -1


def _detect_body_boundary_in_span(
    header_ids: Sequence[int],
    tokenizer: Any,
) -> int | None:
    """Locate relative token index ``rel_body_start`` in ``(0, len(header_ids))`` where the instructions body
    begins after the signature line, using ``split_compositional_header`` when decoded text has a signature/body
    split (or direct token-ID match for ``\\nInstructions:`` markers). Returns ``None`` when no split exists."""
    ids = [int(x) for x in header_ids]
    n = len(ids)
    if n < 2:
        return None

    # 1. Decode-based split via split_compositional_header (handles BPE merges & arbitrary newline spacing cleanly).
    if hasattr(tokenizer, 'decode'):
        header_text = tokenizer.decode(ids)
        sig, body = split_compositional_header(header_text)
        if body:
            c_body = header_text.find(body, len(sig))
            if c_body > 0:
                acc = 0
                for idx, tid in enumerate(ids):
                    piece = tokenizer.decode([tid])
                    next_acc = acc + len(piece)
                    if next_acc > c_body:
                        return idx if idx > 0 else None
                    acc = next_acc

    # 2. Fallback when tokenizer exposes encode() without decode(): direct token-ID match on newline body markers.
    if hasattr(tokenizer, 'encode'):
        for marker in _BODY_MARKERS:
            m_ids = tokenizer.encode(marker, add_special_tokens=False)
            pos = _find_subseq_ids(ids, m_ids, 1)
            if pos > 0:
                return pos
    return None


def detect_header_token_span(
    token_ids: Sequence[int] | np.ndarray,
    tokenizer: Any,
    *,
    min_header_tokens: int = 8,
    search_limit: int = 16384,
    compress_body_only: bool = False,
) -> tuple[int, int] | None:
    """Locate ``(start_tok, end_tok)`` of ``You are inside this call: ...`` up to ``HEADER_STOPS`` in ``token_ids``.

    Uses fast sub-sequence matching on encoded markers (no per-token decode loop), falling back to offset-mapping
    decoding when BPE boundary merging shifts the marker tokens. When ``compress_body_only=True`` and the header
    contains a multi-line signature + instructions body split (via ``split_compositional_header``), narrows the
    returned span to the instructions body so the short signature/type contract stays visible as text. Returns
    ``None`` if absent or shorter than ``min_header_tokens``."""
    res = detect_header_span_and_split(
        token_ids,
        tokenizer,
        min_header_tokens=min_header_tokens,
        search_limit=search_limit,
        compress_body_only=compress_body_only,
    )
    return None if res is None else res[0]


def detect_header_span_and_split(
    token_ids: Sequence[int] | np.ndarray,
    tokenizer: Any,
    *,
    min_header_tokens: int = 8,
    search_limit: int = 16384,
    compress_body_only: bool = False,
) -> tuple[tuple[int, int], int | None] | None:
    """Locate ``((span_start, span_end), rel_body_start)`` for the header span.

    ``rel_body_start`` is the relative token index within ``[span_start, span_end)`` where the instructions body
    begins:
      - ``0`` when ``compress_body_only=True`` narrowed the span to the body (all compressed tokens are ``body``).
      - ``k > 0`` when ``compress_body_only=False`` kept both signature ``[0, k)`` and body ``[k, N)``.
      - ``None`` when no multi-line signature/body boundary was detected (caller falls back to all-``body``).
    """
    ids = [int(x) for x in token_ids[: int(search_limit)]]
    if len(ids) < int(min_header_tokens):
        return None

    raw_span: tuple[int, int] | None = None

    # Try direct token-ID match first (O(N), zero string decode overhead).
    if hasattr(tokenizer, 'encode'):
        open_ids = tokenizer.encode(HEADER_OPEN, add_special_tokens=False)
        pos = _find_subseq_ids(ids, open_ids, 0)
        if pos >= 0:
            stop_positions = []
            for stop in HEADER_STOPS:
                s_ids = tokenizer.encode(stop, add_special_tokens=False)
                sp = _find_subseq_ids(ids, s_ids, pos + len(open_ids))
                if sp > pos:
                    stop_positions.append(sp)
            if stop_positions:
                end = min(stop_positions)
                if end - pos >= int(min_header_tokens):
                    raw_span = (pos, end)

    # Fallback: decode once and map character span back to token indices.
    if raw_span is None and hasattr(tokenizer, 'decode'):
        full_text = tokenizer.decode(ids)
        if HEADER_OPEN in full_text:
            c_start = full_text.index(HEADER_OPEN)
            c_stops = [full_text.find(s, c_start) for s in HEADER_STOPS]
            c_stops = [s for s in c_stops if s > c_start]
            if c_stops:
                c_end = min(c_stops)
                acc = 0
                t_start = None
                t_end = None
                for idx, tid in enumerate(ids):
                    piece = tokenizer.decode([tid])
                    next_acc = acc + len(piece)
                    if t_start is None and next_acc > c_start:
                        t_start = idx
                    if t_start is not None and next_acc >= c_end:
                        t_end = idx + 1
                        break
                    acc = next_acc
                if t_start is not None and t_end is not None and (t_end - t_start) >= int(min_header_tokens):
                    raw_span = (int(t_start), int(t_end))

    if raw_span is None:
        return None

    h_start, h_end = raw_span
    rel_body = _detect_body_boundary_in_span(ids[h_start:h_end], tokenizer)
    if compress_body_only and rel_body is not None:
        body_start = h_start + rel_body
        if h_end - body_start >= int(min_header_tokens):
            return (body_start, h_end), 0
        return None
    return (h_start, h_end), rel_body


@dataclass(frozen=True)
class GeneralCompilerHookConfig:
    hidden_dim: int
    compressed_tokens: int = 16
    num_slots: int = 16
    value_dim: int = 256
    num_heads: int = 4
    subspace_components: int = 0
    site_drop_prob: float = 0.25
    min_header_tokens: int = 24
    lr: float = 2e-4
    allow_imports: bool = True
    use_positional_encoding: bool = True
    compress_body_only: bool = True
    max_compiled_chains_per_step: int = 8

    def to_dict(self) -> dict[str, Any]:
        return {
            'hidden_dim': int(self.hidden_dim),
            'compressed_tokens': int(self.compressed_tokens),
            'num_slots': int(self.num_slots),
            'value_dim': int(self.value_dim),
            'num_heads': int(self.num_heads),
            'subspace_components': int(self.subspace_components),
            'site_drop_prob': float(self.site_drop_prob),
            'min_header_tokens': int(self.min_header_tokens),
            'lr': float(self.lr),
            'allow_imports': bool(self.allow_imports),
            'use_positional_encoding': bool(self.use_positional_encoding),
            'compress_body_only': bool(self.compress_body_only),
            'max_compiled_chains_per_step': int(self.max_compiled_chains_per_step),
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> 'GeneralCompilerHookConfig':
        fields = cls.__dataclass_fields__
        kwargs = {k: v for k, v in data.items() if k in fields}
        # Legacy saved configs predating positional encoding / body-only compression keep full-header behavior.
        kwargs.setdefault('use_positional_encoding', False)
        kwargs.setdefault('compress_body_only', False)
        kwargs.setdefault('max_compiled_chains_per_step', 0)
        return cls(**kwargs)


class GeneralPromptBottleneck(nn.Module):
    """Lightweight FP32 prompt-compression bottleneck for joint training inside general SFT / EI loops.

    Compresses an ``N``-token header embedding span ``[B, N, D]`` (+ optional ``[B, M_sup, D]`` support-trace
    embeddings) into ``K_eff = min(compressed_tokens, N)`` latent prompt-replacement embeddings ``[B, K_eff, D]``
    and a low-DOF subspace coefficient vector ``c in R^k``. Adds parameter-free sinusoidal positional encodings
    (when ``cfg.use_positional_encoding=True``) and a 2-way learned segment embedding (``0=signature``, ``1=body``)
    before cross-attention so token order and header structure are preserved."""

    def __init__(self, cfg: GeneralCompilerHookConfig):
        super().__init__()
        self.config = cfg
        d_in = int(cfg.hidden_dim)
        d = int(cfg.value_dim)
        k_tok = max(1, int(cfg.compressed_tokens))
        m_slots = max(1, int(cfg.num_slots))
        h = max(1, int(cfg.num_heads))
        if d % h != 0:
            raise ValueError(f'value_dim ({d}) must be divisible by num_heads ({h})')

        self.in_norm = nn.LayerNorm(d_in)
        self.in_proj = nn.Linear(d_in, d)
        # 2-way learned segment embedding: 0 = signature/type contract, 1 = instructions body (default fallback).
        self.segment_emb = nn.Embedding(2, d)
        nn.init.normal_(self.segment_emb.weight, std=0.02)
        self.slot_queries = nn.Parameter(torch.randn(1, m_slots, d) * 0.02)
        self.enc_attn = nn.MultiheadAttention(d, h, batch_first=True)
        self.enc_norm = nn.LayerNorm(d)
        self.enc_ffn = nn.Sequential(nn.Linear(d, d * 2), nn.SiLU(), nn.Linear(d * 2, d))

        self.compressed_queries = nn.Parameter(torch.randn(1, k_tok, d) * 0.02)
        self.dec_attn = nn.MultiheadAttention(d, h, batch_first=True)
        self.dec_norm = nn.LayerNorm(d)
        self.out_proj = nn.Linear(d, d_in)
        # Small init keeps initial replacement embeddings well-conditioned while giving non-zero step-0 gradient.
        nn.init.normal_(self.out_proj.weight, std=0.02 / math.sqrt(d))
        nn.init.zeros_(self.out_proj.bias)

        self.subspace_k = max(0, int(cfg.subspace_components))
        if self.subspace_k > 0:
            self.coeff_head = nn.Linear(d, self.subspace_k)
            nn.init.zeros_(self.coeff_head.weight)
            nn.init.zeros_(self.coeff_head.bias)
        else:
            self.coeff_head = None
        self.float()

    def forward(
        self,
        header_embeds: torch.Tensor,
        *,
        support_embeds: torch.Tensor | None = None,
        segment_ids: torch.Tensor | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor | None]:
        """Compress ``header_embeds`` ``[B, N, D]`` -> ``(compressed [B, K_eff, D], coeffs)``.

        ``segment_ids`` (optional ``[N]`` or ``[B, N]`` int tensor with values ``0=signature``, ``1=body``) tags each
        header token with its structural segment; when omitted, defaults cleanly to ``body`` (1).
        """
        orig_dtype = header_embeds.dtype
        bsz = int(header_embeds.shape[0])
        n_src = int(header_embeds.shape[1])
        k_eff = max(1, min(int(self.config.compressed_tokens), n_src))
        x = self.in_proj(self.in_norm(header_embeds.float()))

        if segment_ids is None:
            seg = torch.full((bsz, n_src), SEGMENT_BODY, dtype=torch.long, device=x.device)
        else:
            seg = segment_ids.to(device=x.device, dtype=torch.long)
            if seg.ndim == 1:
                seg = seg.unsqueeze(0).expand(bsz, -1)
            if tuple(seg.shape) != (bsz, n_src):
                raise ValueError(f'segment_ids shape {tuple(seg.shape)} != expected ({bsz}, {n_src})')
            seg = seg.clamp(0, 1)
        x = x + self.segment_emb(seg)

        use_pe = bool(getattr(self.config, 'use_positional_encoding', True))
        if use_pe:
            x = x + sinusoidal_positional_encoding(n_src, int(x.shape[-1]), device=x.device)

        if support_embeds is not None and support_embeds.shape[1] > 0:
            sup = self.in_proj(self.in_norm(support_embeds.to(device=x.device, dtype=torch.float32)))
            sup = sup + self.segment_emb.weight[SEGMENT_BODY].view(1, 1, -1)
            if use_pe:
                sup = sup + sinusoidal_positional_encoding(int(sup.shape[1]), int(sup.shape[-1]), device=x.device)
            x = torch.cat([x, sup], dim=1)

        q = self.slot_queries.to(device=x.device, dtype=torch.float32).expand(bsz, -1, -1)
        kv = F.layer_norm(x, (int(x.shape[-1]),))
        slots, _ = self.enc_attn(q, kv, kv, need_weights=False)
        slots = slots + q
        slots = slots + self.enc_ffn(self.enc_norm(slots))

        cq = self.compressed_queries[:, :k_eff, :].to(device=x.device, dtype=torch.float32).expand(bsz, -1, -1)
        dec, _ = self.dec_attn(cq, slots, slots, need_weights=False)
        dec = self.dec_norm(dec + cq)
        compressed = self.out_proj(dec).to(dtype=orig_dtype)

        coeffs = None
        if self.coeff_head is not None:
            pooled_slots = slots.mean(dim=1)
            coeffs = torch.tanh(self.coeff_head(pooled_slots[0] if bsz == 1 else pooled_slots))
        return compressed, coeffs


def _extract_import_pos_and_len(
    item: Any,
    sources: Mapping[str, Any] | None = None,
) -> tuple[int, int | None, str | None]:
    """Extract ``(pos, length_or_None, dict_pos_key_or_None)`` from an import record.

    Supports both Natlang's canonical ``(at, key)`` tuples (resolving span length from ``sources[key]``),
    3-tuples ``(at, key, length)``, and dict records ``{'pos'|'start'|'at': ..., 'len'|'length': ...}``.
    """
    if isinstance(item, Mapping):
        pos_key = next((k for k in ('pos', 'start', 'at') if k in item), None)
        if pos_key is None:
            raise ValueError(f'Import mapping missing position key (pos/start/at): {item!r}')
        pos = int(item[pos_key])
        length_raw = item.get('len', item.get('length'))
        if length_raw is not None:
            length: int | None = int(length_raw)
        elif 'stop' in item or 'end' in item:
            end_v = int(item['stop'] if 'stop' in item else item['end'])
            length = max(0, end_v - pos)
        elif sources and item.get('key') in sources:
            spec = sources[item['key']]
            length = int(spec['stop']) - int(spec['start'])
        else:
            length = None
        return pos, length, pos_key

    if isinstance(item, (tuple, list)) and len(item) >= 2:
        pos = int(item[0])
        key = item[1]
        if len(item) >= 3 and isinstance(item[2], (int, np.integer)):
            length = int(item[2])
        elif sources and key in sources:
            spec = sources[key]
            length = int(spec['stop']) - int(spec['start'])
        else:
            length = None
        return pos, length, None

    raise ValueError(f'Unsupported chain import format: {item!r}')


def imports_disjoint_from_span(
    imports: Sequence[Any] | None,
    span: tuple[int, int],
    *,
    sources: Mapping[str, Any] | None = None,
) -> bool:
    """Return True iff every import span ``[pos, pos + len)`` lies strictly outside ``[span_start, span_end)``."""
    if not imports:
        return True
    span_start, span_end = int(span[0]), int(span[1])
    for item in imports:
        try:
            pos, length, _ = _extract_import_pos_and_len(item, sources)
        except (ValueError, KeyError, TypeError):
            return False
        if pos >= span_end:
            continue
        if length is not None and length >= 0 and (pos + length) <= span_start:
            continue
        return False
    return True


def shift_chain_imports(
    imports: Sequence[Any],
    span: tuple[int, int],
    k_eff: int,
    *,
    sources: Mapping[str, Any] | None = None,
) -> list[Any]:
    """Shift every post-header import position by ``delta = k_eff - (span_end - span_start)``.

    Pre-header imports (``pos + len <= span_start``) keep their exact position. Raises ``ValueError`` if any
    import overlaps ``[span_start, span_end)`` or has unknown length starting before ``span_end``.
    """
    span_start, span_end = int(span[0]), int(span[1])
    if span_end <= span_start:
        raise ValueError(f'Invalid header span {span}')
    delta = int(k_eff) - (span_end - span_start)
    shifted: list[Any] = []
    for item in imports:
        pos, length, pos_key = _extract_import_pos_and_len(item, sources)
        if pos >= span_end:
            new_pos = pos + delta
        elif length is not None and length >= 0 and (pos + length) <= span_start:
            new_pos = pos
        else:
            raise ValueError(
                f'Import at pos={pos} (len={length}) overlaps compressed header span [{span_start}, {span_end})'
            )
        if isinstance(item, Mapping):
            assert pos_key is not None
            updated = dict(item)
            updated[pos_key] = int(new_pos)
            if 'stop' in updated and length is not None and pos >= span_end:
                updated['stop'] = int(new_pos) + int(length)
            if 'end' in updated and length is not None and pos >= span_end:
                updated['end'] = int(new_pos) + int(length)
            shifted.append(updated)
        elif isinstance(item, tuple):
            shifted.append((int(new_pos), *item[1:]))
        else:
            shifted.append([int(new_pos), *item[1:]])
    return shifted


def build_header_segment_ids(
    span_len: int,
    rel_body_start: int | None,
    *,
    device: torch.device | str = 'cpu',
) -> torch.Tensor:
    """Build ``[span_len]`` segment-ID tensor (``0=signature``, ``1=body``) from ``rel_body_start``."""
    seg = torch.full((int(span_len),), SEGMENT_BODY, dtype=torch.long, device=device)
    if rel_body_start is not None and 0 < int(rel_body_start) < int(span_len):
        seg[: int(rel_body_start)] = SEGMENT_SIGNATURE
    return seg


def splice_compressed_header_chain(
    embeds: torch.Tensor,
    positions: torch.Tensor,
    header_span: tuple[int, int],
    bottleneck: GeneralPromptBottleneck,
    *,
    support_embeds: torch.Tensor | None = None,
    segment_ids: torch.Tensor | None = None,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor | None, dict[str, float]]:
    """Replace ``embeds[start:end]`` (``N`` tokens) with ``K_eff`` compressed embeddings and shift ``positions``.

    Returns ``(new_embeds [L', D], shifted_positions, subspace_coeffs, metrics)``. Raises ``ValueError`` if any
    supervised target position falls inside or before the header span."""
    start, end = int(header_span[0]), int(header_span[1])
    n_hdr = end - start
    if n_hdr <= 0 or start < 0 or end > int(embeds.shape[0]):
        raise ValueError(f'Invalid header span {header_span} for sequence length {int(embeds.shape[0])}')
    if positions.numel() > 0 and int(positions.min().item()) < end - 1:
        raise ValueError(f'Supervised target position {int(positions.min().item())} precedes header end {end}')

    hdr_in = embeds[start:end].unsqueeze(0)
    compressed, coeffs = bottleneck(hdr_in, support_embeds=support_embeds, segment_ids=segment_ids)
    k_eff = int(compressed.shape[1])
    saved = n_hdr - k_eff
    new_embeds = torch.cat([embeds[:start], compressed[0], embeds[end:]], dim=0)
    shifted_positions = positions - int(saved)
    metrics = {
        'header_tokens': float(n_hdr),
        'compiled_tokens': float(k_eff),
        'tokens_saved': float(saved),
        'compression_ratio': float(n_hdr) / float(max(1, k_eff)),
    }
    return new_embeds, shifted_positions, coeffs, metrics


def _segment_is_on_policy_only(seg_row: Any, chain_on_policy: bool = False) -> bool:
    """Return True if a segment carries ``on_policy_only=True`` (explicitly or inherited from chain)."""
    if isinstance(seg_row, Mapping):
        return bool(seg_row.get('on_policy_only', chain_on_policy))
    return bool(chain_on_policy)


def chain_has_on_policy_only(chain: Mapping[str, Any]) -> bool:
    """Return True if a chain or any of its supervised segments carries ``on_policy_only=True``."""
    chain_flag = bool(chain.get('on_policy_only', False))
    if chain_flag:
        return True
    for seg in chain.get('segs') or ():
        seg_row = seg[2] if isinstance(seg, (tuple, list)) and len(seg) >= 3 else None
        if _segment_is_on_policy_only(seg_row, chain_flag):
            return True
    return False


def _supports_lfm3_fast_inputs_embeds(model: nn.Module) -> bool:
    inner = getattr(model, 'model', None)
    return bool(
        inner is not None
        and hasattr(inner, 'layers')
        and hasattr(inner, 'embedding_norm')
        and hasattr(inner, 'rotary_emb')
    )


class GeneralCompilerHook:
    """Drop-in opt-in general-training compiler hook for ``exp0_sft.py``.

    Partitions a step's ``step_chains`` into:
      - ``passthrough_chains``: chains without a site header OR dropped via ``site_drop_prob`` (trained normally).
      - ``compiled_items``: ``[(chain, header_span)]`` trained jointly via ``step_backward`` on compressed
        ``inputs_embeds``, sending gradients into BOTH ``GeneralPromptBottleneck`` and the live LFM3 LoRA.
    """

    def __init__(self, cfg: GeneralCompilerHookConfig, tokenizer: Any, *, device: str | torch.device = 'cpu', seed: int = 0):
        self.config = cfg
        self.tokenizer = tokenizer
        self.device = torch.device(device)
        self.rng = random.Random(int(seed))
        self.module = GeneralPromptBottleneck(cfg).to(self.device)
        self.optimizer = torch.optim.AdamW(self.module.parameters(), lr=float(cfg.lr), betas=(0.9, 0.95), weight_decay=0.01)
        self._span_cache: dict[int, tuple[int, int] | None] = {}
        self._split_cache: dict[int, int | None] = {}

    def header_span_of(self, chain: Mapping[str, Any]) -> tuple[int, int] | None:
        key = id(chain)
        if key not in self._span_cache:
            ids = chain.get('ids')
            imports = chain.get('imports')
            rel_body: int | None = None
            if ids is None or (imports and not self.config.allow_imports):
                span = None
            else:
                detected = detect_header_span_and_split(
                    ids,
                    self.tokenizer,
                    min_header_tokens=self.config.min_header_tokens,
                    compress_body_only=bool(self.config.compress_body_only),
                )
                span = None if detected is None else detected[0]
                rel_body = None if detected is None else detected[1]
                # Ensure every target segment starts strictly after the header span.
                if span is not None:
                    first_seg = min((int(s) for s, _, _ in chain.get('segs') or ()), default=0)
                    if first_seg <= span[1]:
                        span = None
                        rel_body = None
                # Allow chains WITH imports iff every import span lies strictly outside [span_start, span_end).
                if span is not None and imports:
                    if not imports_disjoint_from_span(imports, span, sources=chain.get('sources')):
                        span = None
                        rel_body = None
            self._span_cache[key] = span
            self._split_cache[key] = rel_body
        return self._span_cache[key]

    def partition_step_chains(
        self,
        chains: Sequence[dict[str, Any]],
        *,
        supports_imports: bool = True,
    ) -> tuple[list[dict[str, Any]], list[tuple[dict[str, Any], tuple[int, int]]], dict[str, int]]:
        """Split ``chains`` into ``(uncompiled_chains, compiled_items, counts)`` applying ``site_drop_prob``."""
        uncompiled: list[dict[str, Any]] = []
        compiled: list[tuple[dict[str, Any], tuple[int, int]]] = []
        counts = {
            'no_header': 0,
            'site_dropped': 0,
            'capped_to_uncompiled': 0,
            'compiled': 0,
            'compiled_with_imports': 0,
            'imports_unsupported': 0,
            'skipped_on_policy_only': 0,
        }
        for ch in chains:
            if chain_has_on_policy_only(ch):
                counts['skipped_on_policy_only'] += 1
                uncompiled.append(ch)
                continue
            imports = ch.get('imports') or ()
            sources = ch.get('sources') or {}
            if imports and (not supports_imports or any(sources.get(key) is None for _, key in imports)):
                counts['imports_unsupported'] += 1
                uncompiled.append(ch)
                continue
            span = self.header_span_of(ch)
            if span is None:
                counts['no_header'] += 1
                uncompiled.append(ch)
                continue
            if self.rng.random() < float(self.config.site_drop_prob):
                counts['site_dropped'] += 1
                uncompiled.append(ch)
                continue
            compiled.append((ch, span))
        max_compiled = int(getattr(self.config, 'max_compiled_chains_per_step', 0))
        if max_compiled > 0 and len(compiled) > max_compiled:
            keep_indices = set(self.rng.sample(range(len(compiled)), max_compiled))
            kept: list[tuple[dict[str, Any], tuple[int, int]]] = []
            for idx, item in enumerate(compiled):
                if idx in keep_indices:
                    kept.append(item)
                else:
                    uncompiled.append(item[0])
                    counts['capped_to_uncompiled'] += 1
            compiled = kept
        counts['compiled'] = len(compiled)
        counts['compiled_with_imports'] = sum(1 for ch, _ in compiled if ch.get('imports'))
        return uncompiled, compiled, counts

    def backward_compiled_items(
        self,
        model: nn.Module,
        compiled_items: Sequence[tuple[dict[str, Any], tuple[int, int]]],
        denominator: float,
        *,
        forward_with_imports: Any = None,
        passthrough: bool = True,
        adapters: Any = None,
        trainable_rows: Any = None,
        activation_gib: float | None = None,
        ce_chunk_tokens: int = 512,
    ) -> tuple[float, int, dict[str, float]]:
        """Run joint forward+backward on compressed ``inputs_embeds`` for all ``compiled_items``.

        Gradients accumulate into BOTH ``self.module`` (FP32) AND ``model``'s live LoRA weights.
        Applies ``lfm3_fast.set_checkpointing`` under ``activation_gib`` before each backbone forward
        and computes cross-entropy in ``ce_chunk_tokens`` slices so long compiled chains never spike
        unified memory with uncheckpointed 24-layer activations or full-vocab FP32 logits.
        Chains carrying non-overlapping Neuralese ``imports`` have their post-header import positions shifted
        via ``shift_chain_imports`` and execute through ``forward_with_imports`` or ``lfm3_fast.hidden`` (skipping
        only if the backward caller's model cannot handle imports)."""
        if not compiled_items:
            return 0.0, 0, {
                'compiled_chains': 0.0,
                'compiled_with_imports': 0.0,
                'skipped_unsupported_imports': 0.0,
                'skipped_on_policy_only': 0.0,
                'tokens_saved': 0.0,
                'mean_compression_ratio': 1.0,
            }
        embed_layer = model.get_input_embeddings()
        lm_head = model.lm_head
        device = lm_head.weight.device
        total_nll = 0.0
        total_tokens = 0
        total_hdr = 0.0
        total_cmp = 0.0
        n_compiled = 0
        n_with_imports = 0
        n_skipped_imports = 0
        n_skipped_on_policy_only = 0
        can_lfm3_fast = _supports_lfm3_fast_inputs_embeds(model)
        eff_act_gib = (
            float(activation_gib)
            if activation_gib is not None
            else (10.0 if device.type == 'cuda' else None)
        )
        chunk_sz = max(1, int(ce_chunk_tokens))
        denom_f = float(max(1e-6, denominator))
        backbone_layers = getattr(getattr(model, 'model', None), 'layers', None)

        for chain, span in compiled_items:
            chain_on_pol = bool(chain.get('on_policy_only', False))
            if chain_on_pol:
                n_skipped_on_policy_only += 1
                continue
            imports = chain.get('imports') or ()
            sources = chain.get('sources') or {}
            if imports and forward_with_imports is None and not can_lfm3_fast:
                n_skipped_imports += 1
                continue
            if imports and not imports_disjoint_from_span(imports, span, sources=sources):
                n_skipped_imports += 1
                continue

            ids_t = torch.from_numpy(np.asarray(chain['ids'], dtype=np.int64)).to(device)
            pos_list, tgt_list, w_list = [], [], []
            skipped_seg_on_pol = False
            for start, length, seg_row in chain['segs']:
                if _segment_is_on_policy_only(seg_row, chain_on_pol):
                    skipped_seg_on_pol = True
                    continue
                s, l = int(start), int(length)
                pos_list.append(torch.arange(s - 1, s + l - 1, dtype=torch.long, device=device))
                tgt_list.append(torch.from_numpy(np.asarray(seg_row['sample'], dtype=np.int64)).to(device))
                if 'weight' in seg_row:
                    w_list.append(torch.from_numpy(np.asarray(seg_row['weight'], dtype=np.float32)).to(device))
                else:
                    w_list.append(torch.ones(l, dtype=torch.float32, device=device))
            if skipped_seg_on_pol:
                n_skipped_on_policy_only += 1
            if not pos_list:
                continue
            positions = torch.cat(pos_list)
            targets = torch.cat(tgt_list)
            weights = torch.cat(w_list)
            with torch.no_grad():
                embeds = embed_layer(ids_t)
            rel_body = self._split_cache.get(id(chain))
            seg_ids = (
                build_header_segment_ids(span[1] - span[0], rel_body, device=device)
                if rel_body is not None and rel_body > 0
                else None
            )
            new_embeds, shifted_pos, _coeffs, metrics = splice_compressed_header_chain(
                embeds, positions, span, self.module, segment_ids=seg_ids,
            )
            k_eff = int(metrics['compiled_tokens'])
            new_len = int(new_embeds.shape[0])
            saved_ckpt_flags: list[bool] | None = None
            try:
                if imports:
                    shifted_imports = shift_chain_imports(imports, span, k_eff, sources=sources)
                    if forward_with_imports is not None:
                        h = forward_with_imports(model, new_embeds, shifted_imports, sources, passthrough=passthrough)
                    else:
                        from ..train import lfm3_fast as lfm3_fast_train

                        plan = lfm3_fast_train.passthrough_plan(
                            [(0, shifted_imports, sources)],
                            int(new_embeds.shape[0]),
                            frozen_all=not bool(passthrough),
                        )
                        if plan['fixed']:
                            raise ValueError('fixed native state imports must stay on the uncompiled SFT path')
                        lengths = [int(new_embeds.shape[0])]
                        embed_parts = [new_embeds]
                        for doc_ids in plan['documents']:
                            d_t = torch.from_numpy(np.asarray(doc_ids, dtype=np.int64)).to(device)
                            with torch.no_grad():
                                embed_parts.append(embed_layer(d_t))
                            lengths.append(int(d_t.shape[0]))
                        cat_embeds = torch.cat(embed_parts, dim=0)
                        imp_tensors = lfm3_fast_train.passthrough_tensors(plan, device)
                        if eff_act_gib is not None and backbone_layers is not None:
                            saved_ckpt_flags = [bool(getattr(ly, 'gradient_checkpointing', False)) for ly in backbone_layers]
                            lfm3_fast_train.set_checkpointing(model, int(cat_embeds.shape[0]), eff_act_gib)
                        kw = {k: v for k, v in (('adapters', adapters), ('trainable_rows', trainable_rows)) if v is not None}
                        h_all = lfm3_fast_train.hidden(
                            model, None, lengths=lengths, imports=imp_tensors, inputs_embeds=cat_embeds, **kw,
                        )
                        h = h_all[: int(new_embeds.shape[0])]
                    n_with_imports += 1
                elif can_lfm3_fast and (adapters is not None or trainable_rows is not None):
                    from ..train import lfm3_fast as lfm3_fast_train

                    if eff_act_gib is not None and backbone_layers is not None:
                        saved_ckpt_flags = [bool(getattr(ly, 'gradient_checkpointing', False)) for ly in backbone_layers]
                        lfm3_fast_train.set_checkpointing(model, int(new_embeds.shape[0]), eff_act_gib)
                    kw = {k: v for k, v in (('adapters', adapters), ('trainable_rows', trainable_rows)) if v is not None}
                    h = lfm3_fast_train.hidden(model, None, inputs_embeds=new_embeds, **kw)
                else:
                    backbone = getattr(model, 'model', model)
                    h = backbone(inputs_embeds=new_embeds.unsqueeze(0), use_cache=False).last_hidden_state[0]

                # Chunked cross-entropy backward: bit-exact gradients for lm_head, backbone LoRA, and
                # GeneralPromptBottleneck without materializing [N_pos, V] FP32 logits in one tensor.
                h_sel = h[shifted_pos]
                n_pos = int(shifted_pos.shape[0])
                chain_nll = 0.0
                if n_pos > 0:
                    h_sel_det = h_sel.detach().requires_grad_(True)
                    for c0 in range(0, n_pos, chunk_sz):
                        c1 = min(n_pos, c0 + chunk_sz)
                        chunk_logits = lm_head(h_sel_det[c0:c1]).float()
                        chunk_nll = F.cross_entropy(chunk_logits, targets[c0:c1], reduction='none') * weights[c0:c1]
                        chain_nll += float(chunk_nll.sum().detach().item())
                        (chunk_nll.sum() / denom_f).backward()
                        del chunk_logits, chunk_nll
                    h_sel.backward(h_sel_det.grad)
                    del h_sel_det
                del h_sel, h, new_embeds, embeds
            finally:
                if saved_ckpt_flags is not None and backbone_layers is not None:
                    for ly, flag in zip(backbone_layers, saved_ckpt_flags):
                        ly.gradient_checkpointing = flag
            total_nll += chain_nll
            total_tokens += new_len
            total_hdr += metrics['header_tokens']
            total_cmp += metrics['compiled_tokens']
            n_compiled += 1
        denom_cnt = max(1, n_compiled)
        summary = {
            'compiled_chains': float(n_compiled),
            'compiled_with_imports': float(n_with_imports),
            'skipped_unsupported_imports': float(n_skipped_imports),
            'skipped_on_policy_only': float(n_skipped_on_policy_only),
            'mean_header_tokens': round(total_hdr / denom_cnt, 2) if n_compiled else 0.0,
            'mean_compiled_tokens': round(total_cmp / denom_cnt, 2) if n_compiled else 0.0,
            'tokens_saved': round(total_hdr - total_cmp, 2),
            'mean_compression_ratio': round(total_hdr / max(1.0, total_cmp), 4) if n_compiled else 1.0,
        }
        return total_nll, total_tokens, summary

    def zero_grad(self) -> None:
        """Clear accumulated gradients on the compiler module & optimizer (required on OOM retry)."""
        self.optimizer.zero_grad(set_to_none=True)
        for p in self.module.parameters():
            p.grad = None

    def snapshot_rng(self) -> Any:
        """Snapshot the hook's private site-dropout RNG state for deterministic OOM retry replay."""
        return self.rng.getstate()

    def restore_rng(self, state: Any) -> None:
        """Restore the hook's private site-dropout RNG state before an OOM retry."""
        self.rng.setstate(state)

    def step_optimizer(self, lr_scale: float = 1.0, clip: float = 1.0) -> float:
        for group in self.optimizer.param_groups:
            group['lr'] = float(self.config.lr) * float(lr_scale)
        gnorm = float(torch.nn.utils.clip_grad_norm_(self.module.parameters(), float(clip)))
        self.optimizer.step()
        self.optimizer.zero_grad(set_to_none=True)
        return gnorm

    def save(self, path: str | Path, *, step: int = 0) -> str:
        """Atomically save compiler hook state and return the written file's SHA-256 hex digest."""
        import hashlib
        out = Path(path)
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = Path(str(out) + '.tmp')
        torch.save({
            'schema': HOOK_SCHEMA,
            'step': int(step),
            'config': self.config.to_dict(),
            'module': self.module.state_dict(),
            'optimizer': self.optimizer.state_dict(),
            'rng': self.rng.getstate(),
        }, tmp)
        digest = hashlib.sha256(tmp.read_bytes()).hexdigest()
        tmp.replace(out)
        return digest

    def load(self, path: str | Path, *, expected_step: int | None = None, expected_sha256: str | None = None) -> int:
        import hashlib
        p = Path(path)
        if not p.is_file():
            raise FileNotFoundError(f'Missing compiler hook sidecar: {p}')
        if expected_sha256 is not None:
            actual_sha = hashlib.sha256(p.read_bytes()).hexdigest()
            if actual_sha != expected_sha256:
                raise ValueError(
                    f'Compiler hook sidecar sha256 mismatch at {p}: got {actual_sha}, expected {expected_sha256}'
                )
        saved = torch.load(p, map_location=self.device, weights_only=False)
        if saved.get('schema') != HOOK_SCHEMA:
            raise ValueError(f'Unexpected compiler hook schema: {saved.get("schema")!r}')
        loaded_step = int(saved.get('step', 0))
        if expected_step is not None and loaded_step != int(expected_step):
            raise ValueError(
                f'Compiler hook sidecar step mismatch at {p}: sidecar is at step {loaded_step}, '
                f'learner is resuming at step {int(expected_step)}'
            )
        self.module.load_state_dict(saved['module'])
        self.optimizer.load_state_dict(saved['optimizer'])
        if saved.get('rng') is not None:
            self.rng.setstate(saved['rng'])
        return loaded_step
