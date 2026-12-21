"""Tinker sparse top-K logit distillation: cross-tokenizer alignment, compact serialization, and PyTorch KL losses.

Supports:
  - Cross-tokenizer byte/character-offset alignment between any teacher tokenizer (including
    ``tml_renderers.tokenizers.H200kBaseChatTokenizer`` with ``encode_ordinary``/``decode`` and no
    ``__len__`` or ``.encode()``, as well as standard HF tokenizers) and any student HF tokenizer
    (such as ``LFM3-1.7B``).
  - Projection of teacher top-K ``(teacher_tid, logprob)`` distributions onto exact student token IDs
    at every aligned boundary, merging duplicate student targets via ``logaddexp``, optional first-subtoken
    fallback for multi-token teacher pieces, filtering positions whose mapped probability mass falls below
    ``min_mapped_mass`` (default 0.5), and renormalizing cleanly over the matched top-K support.
  - Compact base64 ``int32`` / ``float16`` serializable payloads and sidecars.
  - Differentiable FP32 sparse top-K KL loss (``forward``, ``reverse``, ``jsd``) supporting BOTH:
      1. Passing/teacher trajectories: ``kl_weight * sparse_kl + ce_weight * hard_ce`` on aligned
         positions, ``1.0 * hard_ce`` on unaligned positions.
      2. On-policy student failure trajectories (``on_policy_only=True`` / ``ce_weight=0.0``):
         PURE ``sparse_kl`` with strictly ZERO hard CE toward the student's wrong action.
"""
from __future__ import annotations

import base64
from dataclasses import dataclass, field
import difflib
import hashlib
import json
import math
import os
from pathlib import Path
import pickle
from typing import Any, Mapping, Sequence

import numpy as np
import torch
import torch.nn.functional as F
from torch.utils.checkpoint import checkpoint as torch_checkpoint


TINKER_MAX_TOPK = 20
DEFAULT_TOPK = 16
DEFAULT_MIN_MAPPED_MASS = 0.5
DEFAULT_KL_WEIGHT = 0.7
DEFAULT_KL_TEMP = 1.0
DEFAULT_KL_MODE = 'forward'
VALID_KL_MODES = ('forward', 'reverse', 'jsd')

TOPK_SCHEMA = 'natlang.tinker-topk/1'
RAW_TOPK_SCHEMA = 'natlang.tinker-raw-topk/1'
SIDECAR_SCHEMA = 'natlang.tinker-topk-sidecar/1'


def clamp_topk(k: int) -> int:
    """Clamp requested top-K strictly to Tinker's full-sequence cap ``1 <= K <= 20``."""
    val = int(k)
    if val < 1:
        return 1
    if val > TINKER_MAX_TOPK:
        return TINKER_MAX_TOPK
    return val


def _logaddexp(a: float, b: float) -> float:
    if a == float('-inf'):
        return b
    if b == float('-inf'):
        return a
    if a < b:
        a, b = b, a
    return a + math.log1p(math.exp(b - a))


def _logsumexp_list(vals: Sequence[float]) -> float:
    if not vals:
        return float('-inf')
    m = max(vals)
    if not math.isfinite(m):
        return m
    return m + math.log(sum(math.exp(v - m) for v in vals))


# --------------------------------------------------------------------------- Tokenizer Utilities


def encode_text_plain(tokenizer: Any, text: str) -> list[int]:
    """Encode plain text without special tokens across ``H200kBaseChatTokenizer``, HF tokenizers, and mocks."""
    if not text:
        return []
    if hasattr(tokenizer, 'encode_ordinary'):
        return [int(t) for t in tokenizer.encode_ordinary(text)]
    if hasattr(tokenizer, 'encode'):
        try:
            out = tokenizer.encode(text, add_special_tokens=False)
        except TypeError:
            out = tokenizer.encode(text)
        return [int(t) for t in out]
    raise TypeError(f'Unsupported tokenizer {type(tokenizer).__name__}: missing encode_ordinary/encode')


def decode_token_piece(
    tokenizer: Any,
    token_id: int,
    cache: dict[int, str] | None = None,
) -> str:
    """Decode a single token ID into its exact text piece (cached when ``cache`` is supplied)."""
    tid = int(token_id)
    if cache is not None and tid in cache:
        return cache[tid]
    try:
        piece = tokenizer.decode(
            [tid],
            skip_special_tokens=False,
            clean_up_tokenization_spaces=False,
        )
    except TypeError:
        piece = tokenizer.decode([tid])
    piece_str = str(piece) if piece is not None else ''
    if cache is not None:
        cache[tid] = piece_str
    return piece_str


def _decode_token_ids(tokenizer: Any, token_ids: Sequence[int]) -> str:
    ids = [int(t) for t in token_ids]
    if not ids:
        return ''
    try:
        text = tokenizer.decode(
            ids,
            skip_special_tokens=False,
            clean_up_tokenization_spaces=False,
        )
    except TypeError:
        text = tokenizer.decode(ids)
    return str(text) if text is not None else ''


def is_special_token_id(tokenizer: Any, token_id: int) -> bool:
    """Return True if ``token_id`` is a special/control token for ``tokenizer``."""
    tid = int(token_id)
    fn = getattr(tokenizer, 'is_special_token', None)
    if callable(fn):
        try:
            return bool(fn(tid))
        except Exception:
            pass
    special_ids = getattr(tokenizer, 'all_special_ids', None)
    if special_ids is not None:
        try:
            return tid in special_ids
        except Exception:
            pass
    return False


def tokenizer_vocab_size(tokenizer: Any) -> int | None:
    """Safely determine vocabulary size without assuming ``len(tokenizer)`` is implemented."""
    candidates: list[int] = []
    vs = getattr(tokenizer, 'vocab_size', None)
    if isinstance(vs, int) and vs > 0:
        candidates.append(vs)
    try:
        n = len(tokenizer)
        if isinstance(n, int) and n > 0:
            candidates.append(n)
    except TypeError:
        pass
    get_vocab = getattr(tokenizer, 'get_vocab', None)
    if callable(get_vocab):
        try:
            v = get_vocab()
            if isinstance(v, Mapping) and v:
                candidates.append(max(len(v), max(int(i) for i in v.values()) + 1))
        except Exception:
            pass
    return max(candidates) if candidates else None


def token_char_spans(
    tokenizer: Any,
    token_ids: Sequence[int],
    *,
    decode_cache: dict[int, str] | None = None,
    skip_special: bool = True,
) -> tuple[str, list[tuple[int, int] | None]]:
    """Reconstruct exact visible text and per-token ``(char_start, char_end)`` spans.

    Special tokens (when ``skip_special=True``) receive ``None`` spans so chat-template wrappers
    (e.g. Inkling ``<|content_text|>`` vs LFM3 ``<think>``/``</think>``/``<|im_end|>``) do not distort
    visible character boundaries. Partial UTF-8 byte tokens (yielding ``\\ufffd`` individually) are
    grouped and decoded together so multi-byte characters stay aligned.
    """
    n = len(token_ids)
    spans: list[tuple[int, int] | None] = [None] * n
    chunks: list[str] = []
    cursor = 0
    i = 0
    while i < n:
        tid = int(token_ids[i])
        if skip_special and is_special_token_id(tokenizer, tid):
            i += 1
            continue
        piece = decode_token_piece(tokenizer, tid, decode_cache)
        if '\ufffd' in piece:
            # Group contiguous partial-UTF-8 byte tokens and decode the group jointly.
            j = i + 1
            group = [tid]
            combined = piece
            while j < n and '\ufffd' in combined and len(group) < 8:
                next_tid = int(token_ids[j])
                if skip_special and is_special_token_id(tokenizer, next_tid):
                    break
                group.append(next_tid)
                combined = _decode_token_ids(tokenizer, group)
                j += 1
            if combined:
                start = cursor
                cursor += len(combined)
                chunks.append(combined)
                spans[i] = (start, cursor)
            i = j
            continue
        if piece:
            start = cursor
            cursor += len(piece)
            chunks.append(piece)
            spans[i] = (start, cursor)
        i += 1
    return ''.join(chunks), spans


# --------------------------------------------------------------------------- Student Vocab Projection


class StudentVocabIndex:
    """Fast cached mapper from teacher decoded text pieces to exact student token IDs."""

    def __init__(self, student_tokenizer: Any, *, vocab_size: int | None = None) -> None:
        self.tokenizer = student_tokenizer
        resolved_vs = vocab_size if vocab_size is not None else tokenizer_vocab_size(student_tokenizer)
        self.vocab_size: int | None = int(resolved_vs) if resolved_vs is not None else None
        self._decode_cache: dict[int, str] = {}
        self._exact_cache: dict[str, int | None] = {}
        self._fallback_cache: dict[str, int | None] = {}
        self._raw_vocab: Mapping[str, int] | None = None
        get_vocab = getattr(student_tokenizer, 'get_vocab', None)
        if callable(get_vocab):
            try:
                v = get_vocab()
                if isinstance(v, Mapping):
                    self._raw_vocab = v
            except Exception:
                self._raw_vocab = None
        # Pre-compute short sentinel prefixes for BPE/SentencePiece leading-space disambiguation.
        self._sentinels: list[tuple[str, list[int]]] = []
        for s in ('a', '\n'):
            try:
                s_ids = encode_text_plain(student_tokenizer, s)
                if s_ids:
                    self._sentinels.append((s, s_ids))
            except Exception:
                continue

    def _valid_id(self, tid: int) -> bool:
        if tid < 0:
            return False
        if self.vocab_size is not None and tid >= self.vocab_size:
            return False
        return True

    def _piece_of(self, tid: int) -> str:
        return decode_token_piece(self.tokenizer, tid, self._decode_cache)

    def _disambiguated_encode(self, piece: str) -> list[int]:
        for s_text, s_ids in self._sentinels:
            try:
                full = encode_text_plain(self.tokenizer, s_text + piece)
            except Exception:
                continue
            if len(full) > len(s_ids) and full[:len(s_ids)] == s_ids:
                return full[len(s_ids):]
        return []

    def lookup_exact(self, piece: str) -> int | None:
        """Return the single student token ID whose decoded text equals ``piece`` exactly, else None."""
        if not piece:
            return None
        if piece in self._exact_cache:
            return self._exact_cache[piece]

        found: int | None = None
        try:
            direct = encode_text_plain(self.tokenizer, piece)
        except Exception:
            direct = []
        if len(direct) == 1 and self._valid_id(direct[0]) and self._piece_of(direct[0]) == piece:
            found = int(direct[0])

        if found is None:
            rem = self._disambiguated_encode(piece)
            if len(rem) == 1 and self._valid_id(rem[0]) and self._piece_of(rem[0]) == piece:
                found = int(rem[0])

        if found is None and self._raw_vocab is not None:
            cand = self._raw_vocab.get(piece)
            if isinstance(cand, int) and self._valid_id(cand) and self._piece_of(cand) == piece:
                found = int(cand)

        self._exact_cache[piece] = found
        return found

    def map_piece(
        self,
        piece: str,
        *,
        allow_first_subtoken_fallback: bool = True,
    ) -> tuple[int | None, bool]:
        """Map a teacher text ``piece`` to ``(student_token_id, is_exact)``.

        When ``allow_first_subtoken_fallback=True`` and ``piece`` splits into multiple student tokens,
        projects onto the first student subtoken if its decoded text is a non-empty prefix of ``piece``.
        """
        if not piece:
            return None, False
        exact = self.lookup_exact(piece)
        if exact is not None:
            return exact, True
        if not allow_first_subtoken_fallback:
            return None, False
        if piece in self._fallback_cache:
            tid = self._fallback_cache[piece]
            return tid, False

        fallback: int | None = None
        candidates: list[list[int]] = []
        try:
            direct = encode_text_plain(self.tokenizer, piece)
            if direct:
                candidates.append(direct)
        except Exception:
            pass
        rem = self._disambiguated_encode(piece)
        if rem:
            candidates.append(rem)

        for seq in candidates:
            first_tid = int(seq[0])
            if not self._valid_id(first_tid):
                continue
            first_piece = self._piece_of(first_tid)
            if first_piece and piece.startswith(first_piece):
                fallback = first_tid
                break
        self._fallback_cache[piece] = fallback
        return fallback, False


# --------------------------------------------------------------------------- Alignment & Compact Serialization


@dataclass
class AlignedTopKTargets:
    """Student-aligned sparse top-K teacher log-probability targets for one sample segment."""

    seq_len: int
    k: int
    positions: np.ndarray     # int32 [M]
    ids: np.ndarray           # int32 [M, K], -1 for padded slots
    logprobs: np.ndarray      # float32 [M, K], -inf for padded slots
    valid_mask: np.ndarray    # bool [M, K]
    stats: dict[str, Any] = field(default_factory=dict)

    @property
    def num_aligned(self) -> int:
        return int(len(self.positions))


def align_teacher_topk_to_student(
    teacher_token_ids: Sequence[int],
    teacher_topk: Sequence[Sequence[tuple[int, float]] | None],
    teacher_tokenizer: Any,
    student_token_ids: Sequence[int],
    student_tokenizer: Any,
    *,
    min_mapped_mass: float = DEFAULT_MIN_MAPPED_MASS,
    max_k: int = DEFAULT_TOPK,
    allow_first_subtoken_fallback: bool = True,
    renormalize: bool = True,
    student_vocab_index: StudentVocabIndex | None = None,
    teacher_decode_cache: dict[int, str] | None = None,
    student_decode_cache: dict[int, str] | None = None,
    special_token_map: Mapping[int, int] | None = None,
) -> AlignedTopKTargets:
    """Align teacher sparse top-K distributions to student token boundaries and vocabulary.

    Every student token whose visible character start matches a teacher token's visible character
    start receives the teacher's top-K candidates projected onto student token IDs (merging duplicate
    student IDs via ``logaddexp``). Positions whose total mapped probability mass is below
    ``min_mapped_mass`` (default 0.5) are dropped; kept positions are optionally renormalized cleanly
    over their matched top-K support.
    """
    eff_k = clamp_topk(max_k)
    n_student = len(student_token_ids)
    n_teacher = len(teacher_token_ids)
    if len(teacher_topk) != n_teacher:
        raise ValueError(
            f'teacher_topk length ({len(teacher_topk)}) != teacher_token_ids length ({n_teacher})'
        )

    s_index = student_vocab_index or StudentVocabIndex(student_tokenizer)
    t_cache = teacher_decode_cache if teacher_decode_cache is not None else {}
    s_cache = student_decode_cache if student_decode_cache is not None else s_index._decode_cache

    t_text, t_spans = token_char_spans(teacher_tokenizer, teacher_token_ids, decode_cache=t_cache, skip_special=True)
    s_text, s_spans = token_char_spans(student_tokenizer, student_token_ids, decode_cache=s_cache, skip_special=True)

    # Map teacher visible char-start offset -> teacher token index.
    t_start_to_idx: dict[int, int] = {}
    for t_idx, span in enumerate(t_spans):
        if span is not None and span[0] not in t_start_to_idx:
            t_start_to_idx[span[0]] = t_idx

    # Build student visible char offset -> teacher visible char offset via exact matching blocks.
    if t_text == s_text:
        blocks = [(0, 0, len(t_text))] if t_text else []
    elif t_text and s_text:
        sm = difflib.SequenceMatcher(None, t_text, s_text, autojunk=False)
        blocks = [(b.a, b.b, b.size) for b in sm.get_matching_blocks() if b.size > 0]
    else:
        blocks = []

    def _map_s_char_to_t_char(s_char: int) -> int | None:
        # Blocks are strictly ordered by s_start (b); binary search or small linear scan.
        lo, hi = 0, len(blocks) - 1
        while lo <= hi:
            mid = (lo + hi) // 2
            tb, sb, sz = blocks[mid]
            if s_char < sb:
                hi = mid - 1
            elif s_char >= sb + sz:
                lo = mid + 1
            else:
                return tb + (s_char - sb)
        return None

    pos_list: list[int] = []
    ids_rows: list[list[int]] = []
    lps_rows: list[list[float]] = []

    visible_student_tokens = 0
    aligned_boundaries = 0
    dropped_low_mass = 0
    mapped_masses: list[float] = []
    exact_hits = 0
    fallback_hits = 0

    for s_idx, s_span in enumerate(s_spans):
        if s_span is None:
            continue
        visible_student_tokens += 1
        t_char = _map_s_char_to_t_char(s_span[0])
        if t_char is None:
            continue
        t_idx = t_start_to_idx.get(t_char)
        if t_idx is None:
            continue
        raw_entries = teacher_topk[t_idx]
        if not raw_entries:
            continue
        aligned_boundaries += 1

        mapped: dict[int, float] = {}
        for item in raw_entries[:eff_k]:
            if item is None or len(item) < 2:
                continue
            t_tid = int(item[0])
            lp = float(item[1])
            if not math.isfinite(lp):
                continue
            if special_token_map is not None and t_tid in special_token_map:
                s_tid: int | None = int(special_token_map[t_tid])
                is_exact = True
            elif is_special_token_id(teacher_tokenizer, t_tid):
                continue
            else:
                piece = decode_token_piece(teacher_tokenizer, t_tid, t_cache)
                if not piece:
                    continue
                s_tid, is_exact = s_index.map_piece(
                    piece,
                    allow_first_subtoken_fallback=allow_first_subtoken_fallback,
                )
            if s_tid is None or not s_index._valid_id(s_tid):
                continue
            if is_exact:
                exact_hits += 1
            else:
                fallback_hits += 1
            prev = mapped.get(s_tid)
            mapped[s_tid] = lp if prev is None else _logaddexp(prev, lp)

        if not mapped:
            dropped_low_mass += 1
            continue

        mapped_mass = sum(math.exp(lp) for lp in mapped.values() if lp > -700.0)
        if mapped_mass < float(min_mapped_mass):
            dropped_low_mass += 1
            continue
        mapped_masses.append(min(1.0, mapped_mass))

        ranked = sorted(mapped.items(), key=lambda kv: kv[1], reverse=True)[:eff_k]
        cand_ids = [int(tid) for tid, _ in ranked]
        cand_lps = [float(lp) for _, lp in ranked]
        if renormalize:
            lse = _logsumexp_list(cand_lps)
            cand_lps = [lp - lse for lp in cand_lps]

        pos_list.append(int(s_idx))
        ids_rows.append(cand_ids)
        lps_rows.append(cand_lps)

    m = len(pos_list)
    k_width = max((len(r) for r in ids_rows), default=eff_k)
    k_width = clamp_topk(max(1, k_width))
    positions = np.asarray(pos_list, dtype=np.int32)
    ids_arr = np.full((m, k_width), -1, dtype=np.int32)
    lps_arr = np.full((m, k_width), float('-inf'), dtype=np.float32)
    mask_arr = np.zeros((m, k_width), dtype=bool)
    for row_i, (r_ids, r_lps) in enumerate(zip(ids_rows, lps_rows)):
        w = len(r_ids)
        ids_arr[row_i, :w] = np.asarray(r_ids, dtype=np.int32)
        lps_arr[row_i, :w] = np.asarray(r_lps, dtype=np.float32)
        mask_arr[row_i, :w] = True

    stats = {
        'student_tokens': int(n_student),
        'visible_student_tokens': int(visible_student_tokens),
        'teacher_tokens': int(n_teacher),
        'aligned_positions': int(aligned_boundaries),
        'kept_positions': int(m),
        'dropped_low_mass': int(dropped_low_mass),
        'boundary_match_rate': round(aligned_boundaries / max(1, visible_student_tokens), 4),
        'kept_rate': round(m / max(1, visible_student_tokens), 4),
        'mean_mapped_mass': round(float(np.mean(mapped_masses)), 4) if mapped_masses else 0.0,
        'exact_piece_hits': int(exact_hits),
        'fallback_piece_hits': int(fallback_hits),
    }
    return AlignedTopKTargets(
        seq_len=int(n_student),
        k=int(k_width),
        positions=positions,
        ids=ids_arr,
        logprobs=lps_arr,
        valid_mask=mask_arr,
        stats=stats,
    )


def pack_aligned_topk(
    aligned: AlignedTopKTargets,
    *,
    include_stats: bool = True,
) -> dict[str, Any]:
    """Pack ``AlignedTopKTargets`` into compact JSON/pickle-safe base64 ``int32``/``float16`` dict."""
    m = int(aligned.positions.shape[0])
    k = int(aligned.k)
    pos_le = np.ascontiguousarray(aligned.positions, dtype='<i4')
    ids_le = np.ascontiguousarray(aligned.ids, dtype='<i4')
    lps_f32 = np.where(aligned.valid_mask, np.clip(aligned.logprobs, -65000.0, 0.0), float('-inf'))
    lps_le = np.ascontiguousarray(lps_f32, dtype='<f2')
    out: dict[str, Any] = {
        'schema': TOPK_SCHEMA,
        'seq_len': int(aligned.seq_len),
        'n': m,
        'k': k,
        'pos_b64': base64.b64encode(pos_le.tobytes()).decode('ascii'),
        'ids_b64': base64.b64encode(ids_le.tobytes()).decode('ascii'),
        'lps_b64': base64.b64encode(lps_le.tobytes()).decode('ascii'),
    }
    if include_stats and aligned.stats:
        out['stats'] = dict(aligned.stats)
    return out


def unpack_aligned_topk(payload: AlignedTopKTargets | Mapping[str, Any]) -> AlignedTopKTargets:
    """Unpack either compact base64 ``natlang.tinker-topk/1`` or plain list format into ``AlignedTopKTargets``."""
    if isinstance(payload, AlignedTopKTargets):
        return payload
    if not isinstance(payload, Mapping):
        raise TypeError(f'Expected AlignedTopKTargets or mapping, got {type(payload).__name__}')

    seq_len = int(payload.get('seq_len', 0))
    stats = dict(payload.get('stats') or {}) if isinstance(payload.get('stats'), Mapping) else {}

    if 'pos_b64' in payload and 'ids_b64' in payload and 'lps_b64' in payload:
        n = int(payload.get('n', 0))
        k = int(payload.get('k', DEFAULT_TOPK))
        if n == 0:
            return AlignedTopKTargets(
                seq_len=seq_len,
                k=max(1, k),
                positions=np.zeros((0,), dtype=np.int32),
                ids=np.full((0, max(1, k)), -1, dtype=np.int32),
                logprobs=np.full((0, max(1, k)), float('-inf'), dtype=np.float32),
                valid_mask=np.zeros((0, max(1, k)), dtype=bool),
                stats=stats,
            )
        positions = np.frombuffer(base64.b64decode(payload['pos_b64']), dtype='<i4').astype(np.int32, copy=True)
        ids = np.frombuffer(base64.b64decode(payload['ids_b64']), dtype='<i4').astype(np.int32, copy=True).reshape(n, k)
        lps = np.frombuffer(base64.b64decode(payload['lps_b64']), dtype='<f2').astype(np.float32, copy=True).reshape(n, k)
        valid_mask = (ids >= 0) & np.isfinite(lps)
        lps = np.where(valid_mask, lps, float('-inf'))
        return AlignedTopKTargets(
            seq_len=seq_len or (int(positions.max()) + 1 if len(positions) else 0),
            k=k,
            positions=positions,
            ids=ids,
            logprobs=lps,
            valid_mask=valid_mask,
            stats=stats,
        )

    # Plain human-readable list format: {'pos': [...], 'ids': [[...]], 'lps': [[...]]}
    raw_pos = list(payload.get('pos') or payload.get('positions') or ())
    raw_ids = list(payload.get('ids') or ())
    raw_lps = list(payload.get('lps') or payload.get('logprobs') or ())
    n = len(raw_pos)
    if len(raw_ids) != n or len(raw_lps) != n:
        raise ValueError(f'Mismatched top-K list lengths: pos={n}, ids={len(raw_ids)}, lps={len(raw_lps)}')
    k = int(payload.get('k') or max((len(r) for r in raw_ids), default=1))
    k = max(1, k)
    positions = np.asarray(raw_pos, dtype=np.int32)
    ids_arr = np.full((n, k), -1, dtype=np.int32)
    lps_arr = np.full((n, k), float('-inf'), dtype=np.float32)
    mask_arr = np.zeros((n, k), dtype=bool)
    for i, (r_ids, r_lps) in enumerate(zip(raw_ids, raw_lps)):
        w = min(k, len(r_ids), len(r_lps))
        for j in range(w):
            tid = int(r_ids[j])
            lp = float(r_lps[j])
            if tid >= 0 and math.isfinite(lp):
                ids_arr[i, j] = tid
                lps_arr[i, j] = lp
                mask_arr[i, j] = True
    return AlignedTopKTargets(
        seq_len=seq_len or (int(positions.max()) + 1 if n else 0),
        k=k,
        positions=positions,
        ids=ids_arr,
        logprobs=lps_arr,
        valid_mask=mask_arr,
        stats=stats,
    )


def pack_raw_teacher_topk(
    topk_rows: Sequence[Sequence[tuple[int, float]] | None],
    *,
    k: int = DEFAULT_TOPK,
) -> dict[str, Any]:
    """Pack raw per-position teacher ``topk_logprobs`` (e.g. from ``tinker_rl_loop.py``) compactly."""
    eff_k = clamp_topk(k)
    seq_len = len(topk_rows)
    pos_list: list[int] = []
    ids_rows: list[list[int]] = []
    lps_rows: list[list[float]] = []
    for idx, entries in enumerate(topk_rows):
        if not entries:
            continue
        r_ids: list[int] = []
        r_lps: list[float] = []
        for item in entries[:eff_k]:
            if item is None or len(item) < 2:
                continue
            tid = int(item[0])
            lp = float(item[1])
            if tid >= 0 and math.isfinite(lp):
                r_ids.append(tid)
                r_lps.append(lp)
        if r_ids:
            pos_list.append(idx)
            ids_rows.append(r_ids)
            lps_rows.append(r_lps)
    m = len(pos_list)
    k_width = max((len(r) for r in ids_rows), default=eff_k)
    k_width = clamp_topk(max(1, k_width))
    pos_le = np.asarray(pos_list, dtype='<i4')
    ids_le = np.full((m, k_width), -1, dtype='<i4')
    lps_f32 = np.full((m, k_width), float('-inf'), dtype=np.float32)
    for i, (r_ids, r_lps) in enumerate(zip(ids_rows, lps_rows)):
        w = len(r_ids)
        ids_le[i, :w] = np.asarray(r_ids, dtype='<i4')
        lps_f32[i, :w] = np.clip(np.asarray(r_lps, dtype=np.float32), -65000.0, 0.0)
    lps_le = np.ascontiguousarray(lps_f32, dtype='<f2')
    return {
        'schema': RAW_TOPK_SCHEMA,
        'seq_len': int(seq_len),
        'n': int(m),
        'k': int(k_width),
        'pos_b64': base64.b64encode(pos_le.tobytes()).decode('ascii'),
        'ids_b64': base64.b64encode(ids_le.tobytes()).decode('ascii'),
        'lps_b64': base64.b64encode(lps_le.tobytes()).decode('ascii'),
    }


def unpack_raw_teacher_topk(
    payload: Mapping[str, Any] | Sequence[Any],
) -> list[list[tuple[int, float]] | None]:
    """Unpack ``pack_raw_teacher_topk`` (or raw list of lists) into per-position ``[(tid, lp), ...]``."""
    if isinstance(payload, (list, tuple)):
        out: list[list[tuple[int, float]] | None] = []
        for entry in payload:
            if not entry:
                out.append(None)
            else:
                out.append([(int(x[0]), float(x[1])) for x in entry if x is not None and len(x) >= 2])
        return out
    if not isinstance(payload, Mapping):
        raise TypeError(f'Unsupported raw top-K payload type: {type(payload).__name__}')
    aligned = unpack_aligned_topk(payload)
    rows: list[list[tuple[int, float]] | None] = [None] * int(aligned.seq_len)
    for i in range(aligned.num_aligned):
        p = int(aligned.positions[i])
        if 0 <= p < aligned.seq_len:
            entries = [
                (int(aligned.ids[i, j]), float(aligned.logprobs[i, j]))
                for j in range(aligned.k)
                if bool(aligned.valid_mask[i, j])
            ]
            rows[p] = entries or None
    return rows


def extract_tinker_topk_from_response(
    obj: Any,
    *,
    prompt: bool = False,
    last_n: int | None = None,
) -> list[list[tuple[int, float]] | None] | None:
    """Extract per-position ``[(token_id, logprob), ...]`` from a Tinker ``SampleResponse`` or ``SampledSequence``."""
    attr = 'topk_prompt_logprobs' if prompt else 'topk_logprobs'
    raw = obj.get(attr) if isinstance(obj, Mapping) else getattr(obj, attr, None)
    if raw is None:
        return None
    rows: list[list[tuple[int, float]] | None] = []
    for entry in raw:
        if entry is None:
            rows.append(None)
            continue
        parsed: list[tuple[int, float]] = []
        for pair in entry:
            if pair is None or len(pair) < 2:
                continue
            tid = int(pair[0])
            lp = float(pair[1])
            if tid >= 0 and math.isfinite(lp):
                parsed.append((tid, lp))
        rows.append(parsed if parsed else None)
    if last_n is not None and last_n > 0 and len(rows) > last_n:
        rows = rows[-int(last_n):]
    return rows


def token_ids_sha256(token_ids: Sequence[int] | np.ndarray) -> str:
    """Deterministic SHA-256 hex digest of an integer token ID sequence (little-endian int32)."""
    arr = np.ascontiguousarray(np.asarray(token_ids, dtype='<i4'))
    return hashlib.sha256(arr.tobytes()).hexdigest()


def write_topk_sidecar(path: str | os.PathLike[str], entries: Sequence[Mapping[str, Any]]) -> Path:
    """Atomically write an aligned top-K sidecar (JSONL or pickle by extension)."""
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(f'.{out.name}.{os.getpid()}.tmp')
    if out.suffix == '.pkl':
        with tmp.open('wb') as fh:
            pickle.dump({'schema': SIDECAR_SCHEMA, 'entries': list(entries)}, fh, protocol=pickle.HIGHEST_PROTOCOL)
    else:
        with tmp.open('w', encoding='utf-8', newline='\n') as fh:
            for item in entries:
                fh.write(json.dumps(dict(item), ensure_ascii=False) + '\n')
    os.replace(tmp, out)
    return out


def load_topk_sidecar(path: str | os.PathLike[str]) -> list[dict[str, Any]]:
    """Load an aligned top-K sidecar (``.jsonl`` or ``.pkl``)."""
    p = Path(path)
    if not p.is_file():
        raise FileNotFoundError(f'Tinker top-K sidecar not found: {p}')
    if p.suffix == '.pkl':
        with p.open('rb') as fh:
            loaded = pickle.load(fh)
        if isinstance(loaded, Mapping) and isinstance(loaded.get('entries'), list):
            return [dict(x) for x in loaded['entries'] if isinstance(x, Mapping)]
        if isinstance(loaded, list):
            return [dict(x) for x in loaded if isinstance(x, Mapping)]
        raise ValueError(f'Unexpected pickle sidecar structure in {p}')
    entries: list[dict[str, Any]] = []
    with p.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            s = line.strip()
            if not s:
                continue
            obj = json.loads(s)
            if isinstance(obj, dict):
                entries.append(obj)
    return entries


# --------------------------------------------------------------------------- Differentiable PyTorch Losses


def sparse_topk_kl_loss(
    logits: torch.Tensor,
    topk_ids: torch.Tensor,
    topk_lps: torch.Tensor,
    topk_mask: torch.Tensor,
    *,
    temperature: float = DEFAULT_KL_TEMP,
    mode: str = DEFAULT_KL_MODE,
    reduction: str = 'none',
) -> torch.Tensor:
    """Differentiable FP32 sparse top-K divergence between teacher top-K distribution and student logits.

    Uses full-vocabulary ``log_softmax(logits / T)`` gathered at ``topk_ids`` so probability mass
    placed on wrong off-support tokens (critical for on-policy student failure distillation!) receives
    direct negative gradient:

    - ``mode="forward"``: ``sum_{k in S} p_T(k) * (log p_T(k) - log p_S_full(k))``
      (exact full-vocab KL(p_T || p_S) when p_T is supported on S; strictly >= 0, 0 iff exact match).
    - ``mode="reverse"``: ``KL(p_S_cond || p_T) - log Z_S`` where ``p_S_cond`` is student conditional
      over S and ``Z_S = sum_{k in S} p_S_full(k)`` (mode-seeking within S + smooth mass-capture penalty
      outside S; strictly >= 0, finite everywhere, 0 iff exact match).
    - ``mode="jsd"``: exact full-vocabulary Jensen-Shannon divergence with analytic off-support tail
      ``0.5 * (1 - Z_S) * log(2)`` (bounded in ``[0, log(2)]``, strictly >= 0, 0 iff exact match).

    Rows where ``topk_mask`` has zero valid entries return ``0.0`` with zero gradient.
    """
    if mode not in VALID_KL_MODES:
        raise ValueError(f'Unsupported sparse_topk_kl_loss mode {mode!r}; expected one of {VALID_KL_MODES}')
    temp = float(temperature)
    if not math.isfinite(temp) or temp <= 0.0:
        raise ValueError(f'temperature must be positive and finite, got {temperature!r}')

    if logits.ndim != 2:
        raise ValueError(f'logits must be 2D [N, V], got shape {tuple(logits.shape)}')
    n, vocab = logits.shape
    if n == 0:
        empty = logits.new_zeros((0,), dtype=torch.float32)
        return empty if reduction == 'none' else empty.sum()

    mask = topk_mask.to(device=logits.device, dtype=torch.bool)
    safe_ids = torch.where(mask, topk_ids.to(device=logits.device, dtype=torch.long).clamp(0, vocab - 1), 0)
    has_valid = mask.any(dim=-1)

    # Full-vocab student log-probs in FP32.
    s_scaled = logits.float() / temp
    s_log_probs_full = F.log_softmax(s_scaled, dim=-1)
    s_lp = s_log_probs_full.gather(dim=-1, index=safe_ids)  # [N, K]

    # Renormalized teacher distribution over valid top-K support S (at temperature T).
    t_raw = topk_lps.to(device=logits.device, dtype=torch.float32) / temp
    # Replace all-invalid rows with 0 at slot 0 to guarantee zero NaNs in log_softmax/backward.
    row_safe_mask = mask.clone()
    row_safe_mask[~has_valid, 0] = True
    t_masked = torch.where(row_safe_mask, t_raw, torch.full_like(t_raw, float('-inf')))
    t_log_p = F.log_softmax(t_masked, dim=-1)
    t_p = torch.where(mask, torch.exp(t_log_p), torch.zeros_like(t_log_p))

    if mode == 'forward':
        # sum_{k in S} p_T(k) * (log p_T(k) - log p_S_full(k))
        terms = torch.where(mask, t_p * (t_log_p - s_lp), torch.zeros_like(t_p))
        loss = terms.sum(dim=-1).clamp_min(0.0)
    elif mode == 'reverse':
        # Conditional student distribution on S + exact off-support capture penalty (-log Z_S).
        s_lp_masked = torch.where(row_safe_mask, s_lp, torch.full_like(s_lp, float('-inf')))
        log_z_s = torch.logsumexp(s_lp_masked, dim=-1).clamp_max(0.0)  # <= 0
        s_cond_log_p = s_lp_masked - log_z_s.unsqueeze(-1)
        s_cond_p = torch.where(mask, torch.exp(s_cond_log_p), torch.zeros_like(s_cond_log_p))
        kl_within = torch.where(mask, s_cond_p * (s_cond_log_p - t_log_p), torch.zeros_like(s_cond_p)).sum(dim=-1)
        loss = (kl_within - log_z_s).clamp_min(0.0)
    else:  # 'jsd'
        # Exact full-vocab JSD(p_T || p_S) with analytic tail mass (1 - Z_S).
        s_lp_masked = torch.where(row_safe_mask, s_lp, torch.full_like(s_lp, float('-inf')))
        s_p = torch.where(mask, torch.exp(s_lp.clamp_max(0.0)), torch.zeros_like(s_lp))
        z_s = s_p.sum(dim=-1).clamp(0.0, 1.0)
        log_half = math.log(0.5)
        log_m = torch.logaddexp(t_log_p + log_half, s_lp_masked + log_half)
        term_t = torch.where(mask, t_p * (t_log_p - log_m), torch.zeros_like(t_p)).sum(dim=-1)
        term_s = torch.where(mask, s_p * (s_lp - log_m), torch.zeros_like(s_p)).sum(dim=-1)
        tail_term = (1.0 - z_s) * math.log(2.0)
        loss = (0.5 * (term_t + term_s + tail_term)).clamp_min(0.0)

    if temp != 1.0:
        loss = loss * (temp * temp)

    loss = torch.where(has_valid, loss, torch.zeros_like(loss))

    if reduction == 'none':
        return loss
    if reduction == 'sum':
        return loss.sum()
    if reduction == 'mean':
        denom = has_valid.float().sum().clamp_min(1.0)
        return loss.sum() / denom
    raise ValueError(f'Unsupported reduction {reduction!r}; expected none, mean, or sum')


def combined_distill_loss(
    logits: torch.Tensor,
    targets: torch.Tensor,
    topk_ids: torch.Tensor,
    topk_lps: torch.Tensor,
    topk_mask: torch.Tensor,
    *,
    kl_weight: float = DEFAULT_KL_WEIGHT,
    ce_weight: float | None = None,
    on_policy_only: bool | torch.Tensor = False,
    temperature: float = DEFAULT_KL_TEMP,
    mode: str = DEFAULT_KL_MODE,
    allowed: torch.Tensor | None = None,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    """Combine sparse top-K KL with hard-target CE per token.

    Policy:
      - Normal passing/teacher tokens (``on_policy_only=False``):
          - Aligned positions (``aligned=True``): ``kl_weight * sparse_kl + ce_weight * hard_ce``
            (default ``ce_weight = 1.0 - kl_weight``).
          - Unaligned positions (``aligned=False``): ``1.0 * hard_ce``.
      - On-policy student failure tokens (``on_policy_only=True``):
          - Aligned positions: PURE ``1.0 * sparse_kl`` (or ``0.0`` if ``kl_weight == 0``), with
            strictly ZERO hard CE toward the student's wrong token!
          - Unaligned positions: ``0.0`` (NEVER hard CE toward the student's wrong token!).

    Returns ``(total_loss, kl_loss, ce_loss, aligned_mask)``, each shape ``[N]``.
    """
    logits_fp32 = logits.float()
    if allowed is not None:
        logits_fp32 = logits_fp32.masked_fill(~allowed, float('-inf'))

    mask = topk_mask.to(device=logits.device, dtype=torch.bool)
    aligned = mask.any(dim=-1)
    n = logits_fp32.shape[0]

    if isinstance(on_policy_only, torch.Tensor):
        on_pol = on_policy_only.to(device=logits.device, dtype=torch.bool)
    else:
        on_pol = torch.full((n,), bool(on_policy_only), dtype=torch.bool, device=logits.device)

    kl_w = float(kl_weight)
    eff_ce_w = max(0.0, 1.0 - kl_w) if ce_weight is None else float(ce_weight)

    kl_per_tok = sparse_topk_kl_loss(
        logits_fp32,
        topk_ids,
        topk_lps,
        mask,
        temperature=temperature,
        mode=mode,
        reduction='none',
    )

    # Hard CE is computed only for non-on-policy rows (strictly zero gradient on on_policy_only rows!).
    need_ce = ~on_pol
    ce_per_tok = torch.zeros((n,), dtype=torch.float32, device=logits.device)
    if bool(need_ce.any()):
        ce_all = F.cross_entropy(logits_fp32, targets.to(device=logits.device, dtype=torch.long), reduction='none')
        ce_per_tok = torch.where(need_ce, ce_all, ce_per_tok)

    # Per-row weights:
    # Normal rows: aligned -> kl_w * kl + eff_ce_w * ce; unaligned -> 1.0 * ce
    # On-policy rows: aligned -> (1.0 if kl_w > 0 else 0.0) * kl; unaligned -> 0.0
    on_pol_kl_w = 1.0 if kl_w > 0.0 else 0.0
    w_kl = torch.where(
        aligned,
        torch.where(on_pol, logits_fp32.new_full((n,), on_pol_kl_w), logits_fp32.new_full((n,), kl_w)),
        logits_fp32.new_zeros((n,)),
    )
    w_ce = torch.where(
        on_pol,
        logits_fp32.new_zeros((n,)),
        torch.where(aligned, logits_fp32.new_full((n,), eff_ce_w), logits_fp32.new_ones((n,))),
    )

    total = w_kl * kl_per_tok + w_ce * ce_per_tok
    return total, kl_per_tok, ce_per_tok, aligned


def _chunk_distill_step(
    weight: torch.Tensor,
    h_chunk: torch.Tensor,
    targets_chunk: torch.Tensor,
    ids_chunk: torch.Tensor,
    lps_chunk: torch.Tensor,
    mask_chunk: torch.Tensor,
    on_pol_chunk: torch.Tensor,
    kl_weight: float,
    ce_weight: float | None,
    temperature: float,
    mode: str,
    sparse_ids: torch.Tensor | None,
    sparse_rows: torch.Tensor | None,
    allowed: torch.Tensor | None,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    if sparse_ids is not None and sparse_rows is not None and sparse_ids.numel():
        from natlang_neuralese.train import lfm3_fast as lfm3_fast_train

        logits = lfm3_fast_train._head_logits_chunk(h_chunk, weight, sparse_ids, sparse_rows)
    else:
        logits = F.linear(h_chunk, weight).float()
    total, kl, ce, aligned = combined_distill_loss(
        logits,
        targets_chunk,
        ids_chunk,
        lps_chunk,
        mask_chunk,
        kl_weight=kl_weight,
        ce_weight=ce_weight,
        on_policy_only=on_pol_chunk,
        temperature=temperature,
        mode=mode,
        allowed=allowed,
    )
    return total, kl.detach(), ce.detach(), aligned.detach()


def chunked_sparse_topk_loss(
    h_rows: torch.Tensor,
    weight: torch.Tensor,
    targets: torch.Tensor,
    topk_ids: torch.Tensor,
    topk_lps: torch.Tensor,
    topk_mask: torch.Tensor,
    *,
    on_policy_only: torch.Tensor | None = None,
    kl_weight: float = DEFAULT_KL_WEIGHT,
    ce_weight: float | None = None,
    temperature: float = DEFAULT_KL_TEMP,
    mode: str = DEFAULT_KL_MODE,
    chunk: int = 512,
    trainable_rows: Any = None,
    mask: Any = None,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    """Memory-efficient chunked LM-head projection + sparse top-K KL & CE loss.

    Projects ``h_rows`` in chunks of ``chunk`` rows with gradient checkpointing when grad is enabled,
    keeping peak FP32 logit memory tiny even for 16k-token sequences.
    Returns ``(total_per_tok, kl_per_tok_detached, ce_per_tok_detached, aligned_mask)``.
    """
    n = int(h_rows.shape[0])
    device = h_rows.device
    if n == 0:
        z = h_rows.new_zeros((0,), dtype=torch.float32)
        b = h_rows.new_zeros((0,), dtype=torch.bool)
        return z, z, z, b

    on_pol = (
        on_policy_only.to(device=device, dtype=torch.bool)
        if on_policy_only is not None
        else torch.zeros((n,), dtype=torch.bool, device=device)
    )
    s_ids = trainable_rows.token_ids.to(device) if trainable_rows is not None else None
    s_rows = trainable_rows.rows if trainable_rows is not None else None

    totals, kls, ces, aligned_parts = [], [], [], []
    step_sz = max(1, int(chunk))
    for start in range(0, n, step_sz):
        end = min(n, start + step_sz)
        allowed = (
            mask.allowed_rows(start, end, weight.shape[0], device)
            if mask is not None and len(mask)
            else None
        )
        args = (
            weight,
            h_rows[start:end],
            targets[start:end],
            topk_ids[start:end],
            topk_lps[start:end],
            topk_mask[start:end],
            on_pol[start:end],
            float(kl_weight),
            ce_weight,
            float(temperature),
            str(mode),
            s_ids,
            s_rows,
            allowed,
        )
        if torch.is_grad_enabled():
            tot, kl, ce, al = torch_checkpoint(_chunk_distill_step, *args, use_reentrant=False)
        else:
            tot, kl, ce, al = _chunk_distill_step(*args)
        totals.append(tot)
        kls.append(kl)
        ces.append(ce)
        aligned_parts.append(al)

    return torch.cat(totals), torch.cat(kls), torch.cat(ces), torch.cat(aligned_parts)


def collate_chain_batch_topk(
    chains: Sequence[Mapping[str, Any]],
    device: torch.device | str,
    vocab_size: int,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor] | None:
    """Collate per-target ``(topk_ids, topk_lps, topk_mask, on_policy_mask)`` in exact ``row_tensors`` order.

    Returns ``None`` if no segment in ``chains`` carries ``teacher_topk`` or ``on_policy_only``.
    """
    total_targets = 0
    has_any = False
    max_k = 1
    seg_records: list[tuple[int, int, AlignedTopKTargets | None, bool]] = []

    for chain in chains:
        chain_on_pol = bool(chain.get('on_policy_only', False))
        for _, length, row in chain.get('segs') or ():
            seg_len = int(length)
            seg_on_pol = bool(row.get('on_policy_only', chain_on_pol))
            raw_topk = row.get('teacher_topk')
            unpacked: AlignedTopKTargets | None = None
            if raw_topk is not None:
                unpacked = unpack_aligned_topk(raw_topk)
                if unpacked.num_aligned > 0:
                    has_any = True
                    max_k = max(max_k, int(unpacked.k))
            if seg_on_pol:
                has_any = True
            seg_records.append((total_targets, seg_len, unpacked, seg_on_pol))
            total_targets += seg_len

    if not has_any or total_targets == 0:
        return None

    ids_np = np.zeros((total_targets, max_k), dtype=np.int64)
    lps_np = np.full((total_targets, max_k), float('-inf'), dtype=np.float32)
    mask_np = np.zeros((total_targets, max_k), dtype=bool)
    on_pol_np = np.zeros((total_targets,), dtype=bool)

    for offset, seg_len, unpacked, seg_on_pol in seg_records:
        if seg_on_pol:
            on_pol_np[offset:offset + seg_len] = True
        if unpacked is None or unpacked.num_aligned == 0:
            continue
        k_seg = int(unpacked.k)
        pos = unpacked.positions
        in_bounds = (pos >= 0) & (pos < seg_len)
        if not bool(in_bounds.any()):
            continue
        valid_pos = pos[in_bounds]
        seg_ids = unpacked.ids[in_bounds]
        seg_lps = unpacked.logprobs[in_bounds]
        seg_mask = unpacked.valid_mask[in_bounds] & (seg_ids >= 0) & (seg_ids < int(vocab_size)) & np.isfinite(seg_lps)
        rows = offset + valid_pos
        ids_np[rows, :k_seg] = np.where(seg_mask, seg_ids, 0)
        lps_np[rows, :k_seg] = np.where(seg_mask, seg_lps, float('-inf'))
        mask_np[rows, :k_seg] = seg_mask

    return (
        torch.from_numpy(ids_np).to(device),
        torch.from_numpy(lps_np).to(device),
        torch.from_numpy(mask_np).to(device),
        torch.from_numpy(on_pol_np).to(device),
    )
