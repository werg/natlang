"""KB-Teacher -> Compiled-Site Distillation (Mode P: ``soft:instructions`` + ``xs`` adapter).

Distills narrow per-program KB-only SFT teachers (running on the exact same frozen backbone weights, e.g.
``frozen LFM3-1.7B + PositionReader + narrow_program_overlay``) directly into a ``CompiledSiteHead`` (and optional
``LearnedBankBasis``) emitting the Mode-P compiled-site stack (header ``soft:instructions`` native state + compact
``xs`` adapter cores). Because the distilled output is an ordinary ``compile_release`` release, it inherits full
4-engine serving parity (Python native, SGLang, managed ``llama-server``, and in-page ``wllama``) with zero backbone
weight changes and bit-exact zero drift on unrelated programs when detached.

Teacher targets (schema ``natlang.kb-distill-teacher/1``) support BOTH:
  1. Online callable teachers returning dense logits ``(B, S, V)`` / ``(S, V)`` / ``(N_sup, V)`` (or a
     ``KBTeacherLogitSample``) on the exact same frozen backbone weights.
  2. Offline sparse top-K caches stored as JSONL manifests + ``.pt`` tensor sidecars, fail-closed on
     ``decoder_identity`` mismatch and requiring positive gains over both empty and swapped controls unless
     explicitly opted out via ``allow_unverified_teacher=True``.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import os
import random
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Sequence

import torch

from ..common import stable_softmax
from .compiled_site import (
    CompiledSiteHead,
    LearnedBankBasis,
    adapter_distillation_loss,
    compiled_block,
    compose_site_cores,
    core_tensors,
    init_block_values,
)

KB_DISTILL_TEACHER_SCHEMA = 'natlang.kb-distill-teacher/1'
DECODER_IDENTITY_KEYS = (
    'checkpoint_sha256',
    'tokenizer_fingerprint',
    'embedding_weight_sha256',
    'architecture',
)
DEFAULT_KL_TEMPERATURE = 1.0
DEFAULT_KL_WEIGHT = 1.0
DEFAULT_CE_WEIGHT = 0.25


def validate_decoder_identity(
    actual: dict[str, Any] | None,
    expected: dict[str, Any] | None,
) -> None:
    """Fail-closed exact comparison of two native decoder identities."""
    if not isinstance(actual, dict) or not actual:
        raise ValueError('decoder_identity must be a non-empty mapping')
    missing = [k for k in DECODER_IDENTITY_KEYS if not actual.get(k)]
    if missing:
        raise ValueError(f'decoder_identity missing required fields: {missing}')
    if expected is None:
        return
    if not isinstance(expected, dict) or not expected:
        raise ValueError('expected_decoder_identity must be a non-empty mapping')
    if any(not expected.get(key) for key in DECODER_IDENTITY_KEYS):
        raise ValueError('expected_decoder_identity must contain all native identity fields')
    keys = list(dict.fromkeys([*DECODER_IDENTITY_KEYS, *expected.keys()]))
    for key in keys:
        if key not in expected:
            continue
        if key not in actual:
            raise ValueError(f'decoder_identity mismatch: missing field {key!r} (expected {expected[key]!r})')
        if actual[key] != expected[key]:
            raise ValueError(
                f'decoder_identity mismatch on {key!r}: teacher={actual[key]!r} != expected={expected[key]!r}'
            )


@dataclass
class KBTeacherLogitSample:
    """One verified KB-teacher distillation sample (schema ``natlang.kb-distill-teacher/1``).

    Carries either offline sparse top-K log-probabilities (``teacher_topk_ids``, ``teacher_topk_logprobs``) or dense
    ``teacher_logits``, together with strict decoder provenance and KB selectivity verification metrics.
    """
    program_id: str
    scope: str
    decoder_identity: dict[str, Any]
    overlay_sha256: str
    kb_empty_minus_real_nats: float
    kb_swapped_minus_real_nats: float
    teacher_topk_ids: torch.Tensor | None = None
    teacher_topk_logprobs: torch.Tensor | None = None
    teacher_logits: torch.Tensor | None = None
    teacher_log_tail: torch.Tensor | None = None
    labels: torch.Tensor | None = None
    token_weights: torch.Tensor | None = None
    teacher_ce: float | None = None
    sample_id: str = ''
    split: str = 'train'
    site_key: str | None = None
    header: str | None = None
    site: dict[str, Any] | None = None
    schema: str = KB_DISTILL_TEACHER_SCHEMA

    @classmethod
    def from_dense_logits(
        cls,
        teacher_logits: torch.Tensor,
        *,
        program_id: str,
        scope: str,
        decoder_identity: dict[str, Any],
        overlay_sha256: str,
        kb_empty_minus_real_nats: float,
        kb_swapped_minus_real_nats: float,
        top_k: int = 64,
        labels: torch.Tensor | None = None,
        token_weights: torch.Tensor | None = None,
        ignore_index: int = -100,
        keep_dense: bool = False,
        sample_id: str = '',
        split: str = 'train',
        site_key: str | None = None,
        header: str | None = None,
        site: dict[str, Any] | None = None,
    ) -> 'KBTeacherLogitSample':
        """Compress dense FP32/BF16 teacher logits ``(..., V)`` into an offline sparse top-K sample."""
        if teacher_logits.ndim < 2:
            raise ValueError(f'teacher_logits must have ndim >= 2, got shape {tuple(teacher_logits.shape)}')
        with torch.no_grad():
            z = teacher_logits.detach().to(torch.float32)
            vocab = int(z.shape[-1])
            k = max(1, min(int(top_k), vocab))
            logp = stable_softmax.log_softmax(z, dim=-1, compute_dtype=torch.float32)
            topk_logp, topk_ids = torch.topk(logp, k=k, dim=-1)
            _, tail = stable_softmax.topk_tail_logprobs(z, topk_ids)
            ce_val: float | None = None
            if labels is not None:
                lbl = labels.detach().to(device=z.device, dtype=torch.long)
                if lbl.shape == z.shape[:-1]:
                    mask = lbl != int(ignore_index)
                    if token_weights is not None:
                        tw = token_weights.detach().to(device=z.device, dtype=torch.float32)
                        mask = mask & (tw > 0.0)
                    else:
                        tw = None
                    if bool(mask.any()):
                        ce_tok = stable_softmax.cross_entropy(z[mask], lbl[mask], compute_dtype=torch.float32)
                        if tw is not None:
                            w = tw[mask]
                            ce_val = float((ce_tok * w).sum().item() / float(w.sum().clamp_min(1e-12).item()))
                        else:
                            ce_val = float(ce_tok.mean().item())
        return cls(
            program_id=str(program_id),
            scope=str(scope),
            decoder_identity=dict(decoder_identity),
            overlay_sha256=str(overlay_sha256),
            kb_empty_minus_real_nats=float(kb_empty_minus_real_nats),
            kb_swapped_minus_real_nats=float(kb_swapped_minus_real_nats),
            teacher_topk_ids=topk_ids.detach().cpu().to(torch.long).contiguous(),
            teacher_topk_logprobs=topk_logp.detach().cpu().to(torch.float32).contiguous(),
            teacher_logits=(z.detach().cpu().contiguous() if keep_dense else None),
            teacher_log_tail=tail.detach().cpu().to(torch.float32).contiguous(),
            labels=(None if labels is None else labels.detach().cpu().to(torch.long).contiguous()),
            token_weights=(None if token_weights is None else token_weights.detach().cpu().to(torch.float32).contiguous()),
            teacher_ce=ce_val,
            sample_id=str(sample_id),
            split=str(split),
            site_key=site_key,
            header=header,
            site=site,
        )


def validate_kb_teacher_sample(
    sample: KBTeacherLogitSample,
    *,
    expected_decoder_identity: dict[str, Any] | None = None,
    allow_unverified_teacher: bool = False,
    require_targets: bool = False,
) -> None:
    """Fail-closed validation of schema, ``decoder_identity``, KB selectivity, and tensor consistency."""
    if not isinstance(sample, KBTeacherLogitSample):
        raise TypeError(f'expected KBTeacherLogitSample, got {type(sample).__name__}')
    if sample.schema != KB_DISTILL_TEACHER_SCHEMA:
        raise ValueError(
            f'unsupported teacher sample schema {sample.schema!r}; expected {KB_DISTILL_TEACHER_SCHEMA!r}'
        )
    if not isinstance(sample.program_id, str) or not sample.program_id.strip():
        raise ValueError('KBTeacherLogitSample.program_id must be a non-empty string')
    if not isinstance(sample.scope, str) or not sample.scope.strip():
        raise ValueError('KBTeacherLogitSample.scope must be a non-empty string')
    if not isinstance(sample.overlay_sha256, str) or not sample.overlay_sha256.strip():
        raise ValueError('KBTeacherLogitSample.overlay_sha256 must be a non-empty string')
    validate_decoder_identity(sample.decoder_identity, expected_decoder_identity)

    empty_delta = float(sample.kb_empty_minus_real_nats)
    swapped_delta = float(sample.kb_swapped_minus_real_nats)
    if not math.isfinite(empty_delta):
        raise ValueError(f'kb_empty_minus_real_nats must be finite, got {sample.kb_empty_minus_real_nats!r}')
    if not math.isfinite(swapped_delta):
        raise ValueError(f'kb_swapped_minus_real_nats must be finite, got {sample.kb_swapped_minus_real_nats!r}')
    if not allow_unverified_teacher and empty_delta <= 0.0:
        raise ValueError(f'kb_empty_minus_real_nats must be positive for a verified teacher, got {empty_delta}')
    if not allow_unverified_teacher and swapped_delta <= 0.0:
        raise ValueError(
            f'rejecting unverified KB teacher for program={sample.program_id!r} scope={sample.scope!r}: '
            f'kb_swapped_minus_real_nats={swapped_delta:.6f} <= 0 '
            f'(pass allow_unverified_teacher=True to opt out)'
        )

    has_topk = (sample.teacher_topk_ids is not None) or (sample.teacher_topk_logprobs is not None)
    if has_topk:
        if sample.teacher_topk_ids is None or sample.teacher_topk_logprobs is None:
            raise ValueError('sparse teacher sample must carry both teacher_topk_ids and teacher_topk_logprobs')
        if sample.teacher_topk_ids.shape != sample.teacher_topk_logprobs.shape:
            raise ValueError(
                f'teacher_topk_ids shape {tuple(sample.teacher_topk_ids.shape)} != '
                f'teacher_topk_logprobs shape {tuple(sample.teacher_topk_logprobs.shape)}'
            )
        if sample.teacher_topk_ids.ndim < 2 or sample.teacher_topk_ids.shape[-1] < 1:
            raise ValueError(f'teacher_topk_ids must have shape (..., K>=1), got {tuple(sample.teacher_topk_ids.shape)}')
        if sample.teacher_topk_ids.is_floating_point() or sample.teacher_topk_ids.is_complex():
            raise ValueError(f'teacher_topk_ids must have integer dtype, got {sample.teacher_topk_ids.dtype}')
        if bool((sample.teacher_topk_ids < 0).any()):
            raise ValueError('teacher_topk_ids contains negative token IDs')
        if not bool(torch.isfinite(sample.teacher_topk_logprobs).all()):
            raise ValueError('teacher_topk_logprobs contains non-finite values')
        if float(sample.teacher_topk_logprobs.max().item()) > 1e-3:
            raise ValueError(
                f'teacher_topk_logprobs must be log-probabilities (<= 0), got max={float(sample.teacher_topk_logprobs.max()):.6f}'
            )
    if sample.teacher_logits is not None:
        if sample.teacher_logits.ndim < 2:
            raise ValueError(f'teacher_logits must have ndim >= 2, got shape {tuple(sample.teacher_logits.shape)}')
        if not bool(torch.isfinite(sample.teacher_logits).all()):
            raise ValueError('teacher_logits contains non-finite values')
    if require_targets and not has_topk and sample.teacher_logits is None:
        raise ValueError(
            f'KBTeacherLogitSample {sample.sample_id or sample.program_id!r} carries neither sparse top-K nor dense logits'
        )


def save_kb_teacher_cache(
    manifest_path: str | Path,
    samples: Sequence[KBTeacherLogitSample],
    *,
    sidecar_path: str | Path | None = None,
) -> tuple[Path, Path]:
    """Write ``natlang.kb-distill-teacher/1`` JSONL manifest + ``.pt`` tensor sidecar atomically."""
    manifest = Path(manifest_path)
    manifest.parent.mkdir(parents=True, exist_ok=True)
    sidecar = Path(sidecar_path) if sidecar_path is not None else manifest.with_suffix('.pt')
    sidecar.parent.mkdir(parents=True, exist_ok=True)

    try:
        sidecar_rel = os.path.relpath(sidecar, manifest.parent)
    except ValueError:
        sidecar_rel = str(sidecar)

    entries: dict[str, dict[str, torch.Tensor]] = {}
    lines: list[str] = []
    for idx, sample in enumerate(samples):
        # Allow saving unverified samples (e.g. negative controls); load/train enforce verification fail-closed.
        validate_kb_teacher_sample(sample, expected_decoder_identity=None, allow_unverified_teacher=True, require_targets=True)
        tensor_key = sample.sample_id or f'sample_{idx:06d}'
        if tensor_key in entries:
            tensor_key = f'{tensor_key}_{idx:06d}'
        tdict: dict[str, torch.Tensor] = {}
        for field_name in (
            'teacher_topk_ids',
            'teacher_topk_logprobs',
            'teacher_logits',
            'teacher_log_tail',
            'labels',
            'token_weights',
        ):
            val = getattr(sample, field_name)
            if val is not None:
                tdict[field_name] = val.detach().cpu().contiguous()
        entries[tensor_key] = tdict
        row = {
            'schema': KB_DISTILL_TEACHER_SCHEMA,
            'sample_id': tensor_key,
            'program_id': sample.program_id,
            'scope': sample.scope,
            'split': sample.split,
            'decoder_identity': dict(sample.decoder_identity),
            'overlay_sha256': sample.overlay_sha256,
            'kb_empty_minus_real_nats': float(sample.kb_empty_minus_real_nats),
            'kb_swapped_minus_real_nats': float(sample.kb_swapped_minus_real_nats),
            'teacher_ce': None if sample.teacher_ce is None else float(sample.teacher_ce),
            'sidecar': sidecar_rel,
            'tensor_key': tensor_key,
            'site_key': sample.site_key,
            'header': sample.header,
        }
        if sample.site is not None:
            row['site'] = sample.site
        lines.append(json.dumps(row, sort_keys=True))

    tmp_sidecar = sidecar.with_suffix(sidecar.suffix + '.tmp')
    torch.save({'schema': KB_DISTILL_TEACHER_SCHEMA, 'entries': entries}, tmp_sidecar)
    os.replace(tmp_sidecar, sidecar)

    tmp_manifest = manifest.with_suffix(manifest.suffix + '.tmp')
    tmp_manifest.write_text('\n'.join(lines) + ('\n' if lines else ''), encoding='utf-8')
    os.replace(tmp_manifest, manifest)
    return manifest, sidecar


def load_kb_teacher_cache(
    manifest_path: str | Path,
    *,
    expected_decoder_identity: dict[str, Any] | None = None,
    allow_unverified_teacher: bool = False,
    split: str | None = None,
    program_id: str | None = None,
) -> list[KBTeacherLogitSample]:
    """Load and validate a ``natlang.kb-distill-teacher/1`` JSONL manifest + ``.pt`` sidecar cache."""
    manifest = Path(manifest_path)
    raw_lines = [line.strip() for line in manifest.read_text(encoding='utf-8').splitlines() if line.strip()]
    sidecar_cache: dict[Path, dict[str, Any]] = {}
    samples: list[KBTeacherLogitSample] = []

    for line_no, line in enumerate(raw_lines, start=1):
        rec = json.loads(line)
        if not isinstance(rec, dict):
            raise ValueError(f'{manifest}:{line_no}: expected JSON object row')
        if rec.get('schema') != KB_DISTILL_TEACHER_SCHEMA:
            raise ValueError(
                f'{manifest}:{line_no}: unsupported schema {rec.get("schema")!r}; expected {KB_DISTILL_TEACHER_SCHEMA!r}'
            )
        if split is not None and rec.get('split', 'train') != split:
            continue
        if program_id is not None and rec.get('program_id') != program_id:
            continue

        sidecar_ref = rec.get('sidecar')
        if not isinstance(sidecar_ref, str) or not sidecar_ref:
            raise ValueError(f'{manifest}:{line_no}: missing sidecar path')
        sp = Path(sidecar_ref)
        if not sp.is_absolute():
            sp = (manifest.parent / sp).resolve()
        if sp not in sidecar_cache:
            payload = torch.load(sp, map_location='cpu', weights_only=True)
            if not isinstance(payload, dict):
                raise ValueError(f'{sp}: sidecar must be a dict')
            if 'entries' in payload:
                if payload.get('schema') != KB_DISTILL_TEACHER_SCHEMA:
                    raise ValueError(
                        f'{sp}: sidecar schema {payload.get("schema")!r} != {KB_DISTILL_TEACHER_SCHEMA!r}'
                    )
                sidecar_cache[sp] = payload['entries']
            else:
                sidecar_cache[sp] = {'__single__': payload}
        entries = sidecar_cache[sp]
        tkey = rec.get('tensor_key') or rec.get('sample_id')
        if tkey in entries:
            tensors = entries[tkey]
        elif '__single__' in entries:
            tensors = entries['__single__']
        else:
            raise ValueError(f'{manifest}:{line_no}: tensor_key {tkey!r} not found in sidecar {sp}')

        sample = KBTeacherLogitSample(
            program_id=str(rec['program_id']),
            scope=str(rec['scope']),
            decoder_identity=dict(rec['decoder_identity']),
            overlay_sha256=str(rec['overlay_sha256']),
            kb_empty_minus_real_nats=float(rec['kb_empty_minus_real_nats']),
            kb_swapped_minus_real_nats=float(rec['kb_swapped_minus_real_nats']),
            teacher_topk_ids=tensors.get('teacher_topk_ids'),
            teacher_topk_logprobs=tensors.get('teacher_topk_logprobs'),
            teacher_logits=tensors.get('teacher_logits'),
            teacher_log_tail=tensors.get('teacher_log_tail'),
            labels=tensors.get('labels'),
            token_weights=tensors.get('token_weights'),
            teacher_ce=(None if rec.get('teacher_ce') is None else float(rec['teacher_ce'])),
            sample_id=str(rec.get('sample_id') or tkey or ''),
            split=str(rec.get('split') or 'train'),
            site_key=rec.get('site_key'),
            header=rec.get('header'),
            site=rec.get('site'),
            schema=str(rec['schema']),
        )
        validate_kb_teacher_sample(
            sample,
            expected_decoder_identity=expected_decoder_identity,
            allow_unverified_teacher=allow_unverified_teacher,
            require_targets=True,
        )
        samples.append(sample)
    return samples


def kb_teacher_kl_loss(
    student_logits: torch.Tensor,
    labels: torch.Tensor,
    *,
    teacher_logits: torch.Tensor | None = None,
    teacher_topk_ids: torch.Tensor | None = None,
    teacher_topk_logprobs: torch.Tensor | None = None,
    teacher_log_tail: torch.Tensor | None = None,
    temperature: float = DEFAULT_KL_TEMPERATURE,
    kl_weight: float = DEFAULT_KL_WEIGHT,
    ce_weight: float = DEFAULT_CE_WEIGHT,
    token_weights: torch.Tensor | None = None,
    ignore_index: int = -100,
    shift_logits: bool = False,
    use_topk_tail: bool | None = None,
    return_metrics: bool = False,
) -> torch.Tensor | tuple[torch.Tensor, dict[str, float]]:
    """FP32-accumulated temperature-scaled forward KL + optional task CE over supervised tokens only.

    - Strictly masks out prompt, teacher ``<think>``, and ignored positions (``labels == ignore_index`` or
      ``token_weights <= 0``) BEFORE softmax/KL/CE, so masked positions contribute bit-exact zero gradient.
    - Computes ``T^2 * KL(p_teacher || p_student)`` in FP32 via ``stable_softmax`` (Barron 2026 cancellation-free
      numerics) for BOTH dense ``teacher_logits`` and sparse top-K ``(teacher_topk_ids, teacher_topk_logprobs)``.
    - Combines ``kl_weight * kl_loss + ce_weight * ce_loss`` (either term can be opted out by setting weight to ``0.0``).
    """
    temp = float(temperature)
    kw = float(kl_weight)
    cw = float(ce_weight)
    if not math.isfinite(temp) or temp <= 0.0:
        raise ValueError(f'temperature must be finite and > 0, got {temperature!r}')
    if not math.isfinite(kw) or kw < 0.0:
        raise ValueError(f'kl_weight must be finite and >= 0, got {kl_weight!r}')
    if not math.isfinite(cw) or cw < 0.0:
        raise ValueError(f'ce_weight must be finite and >= 0, got {ce_weight!r}')
    if student_logits.ndim < 2:
        raise ValueError(f'student_logits must have ndim >= 2, got shape {tuple(student_logits.shape)}')

    has_dense = teacher_logits is not None
    has_topk = (teacher_topk_ids is not None) or (teacher_topk_logprobs is not None)
    if has_dense and has_topk:
        raise ValueError('provide either dense teacher_logits or sparse top-K teacher tensors, not both')
    if has_topk and (teacher_topk_ids is None or teacher_topk_logprobs is None):
        raise ValueError('sparse top-K distillation requires both teacher_topk_ids and teacher_topk_logprobs')
    if kw > 0.0 and not has_dense and not has_topk:
        raise ValueError('kl_weight > 0 requires either teacher_logits or (teacher_topk_ids, teacher_topk_logprobs)')

    orig_lead = tuple(student_logits.shape[:-1])
    s_logits = student_logits
    lbl = labels.to(device=student_logits.device, dtype=torch.long)
    tw = None if token_weights is None else token_weights.to(device=student_logits.device, dtype=torch.float32)
    t_logits = teacher_logits
    t_ids = teacher_topk_ids
    t_logp = teacher_topk_logprobs
    t_tail = teacher_log_tail

    if shift_logits:
        if s_logits.ndim < 2 or s_logits.shape[-2] < 2:
            raise ValueError(f'shift_logits=True requires sequence length >= 2, got shape {tuple(s_logits.shape)}')
        if tuple(lbl.shape) != orig_lead:
            raise ValueError(f'labels shape {tuple(lbl.shape)} must match student_logits.shape[:-1] {orig_lead}')
        s_logits = s_logits[..., :-1, :]
        lbl = lbl[..., 1:]
        if tw is not None and tuple(tw.shape) == orig_lead:
            tw = tw[..., 1:]
        if t_logits is not None and tuple(t_logits.shape[:-1]) == orig_lead:
            t_logits = t_logits[..., :-1, :]
        if t_ids is not None and tuple(t_ids.shape[:-1]) == orig_lead:
            t_ids = t_ids[..., :-1, :]
        if t_logp is not None and tuple(t_logp.shape[:-1]) == orig_lead:
            t_logp = t_logp[..., :-1, :]
        if t_tail is not None and tuple(t_tail.shape) == orig_lead:
            t_tail = t_tail[..., :-1]

    lead = tuple(s_logits.shape[:-1])
    if tuple(lbl.shape) != lead:
        raise ValueError(f'labels shape {tuple(lbl.shape)} does not match student_logits lead shape {lead}')

    valid_mask = lbl != int(ignore_index)
    if tw is not None:
        if tuple(tw.shape) != lead:
            raise ValueError(f'token_weights shape {tuple(tw.shape)} does not match labels shape {lead}')
        if not bool(torch.isfinite(tw).all()) or bool((tw < 0.0).any()):
            raise ValueError('token_weights must be finite and nonnegative')
        eff_weights = torch.where(valid_mask, tw, torch.zeros_like(tw))
        active_mask = valid_mask & (eff_weights > 0.0)
    else:
        active_mask = valid_mask
        eff_weights = active_mask.to(torch.float32)

    n_sup = int(active_mask.sum().item())
    if n_sup == 0:
        raise ValueError('kb_teacher_kl_loss: no supervised tokens (all labels == ignore_index or zero weight)')

    # Slice strictly to active supervised positions BEFORE softmax/KL/CE so masked positions have bit-exact 0 grad.
    s_active = s_logits[active_mask].to(torch.float32)               # [N_sup, V] FP32
    y_active = lbl[active_mask]                                      # [N_sup]
    w_active = eff_weights[active_mask].to(torch.float32)            # [N_sup] FP32
    w_sum = w_active.sum().clamp_min(1e-12)

    zero_scalar = s_active.new_zeros((), dtype=torch.float32)
    kl_loss = zero_scalar
    if kw > 0.0:
        if has_dense:
            assert t_logits is not None
            if tuple(t_logits.shape[:-1]) == lead:
                t_active = t_logits[active_mask]
            elif t_logits.ndim == 2 and t_logits.shape[0] == n_sup:
                t_active = t_logits
            else:
                raise ValueError(
                    f'teacher_logits shape {tuple(t_logits.shape)} matches neither lead {lead} nor supervised count {n_sup}'
                )
            if t_active.shape[-1] != s_active.shape[-1]:
                raise ValueError(
                    f'teacher vocab {t_active.shape[-1]} != student vocab {s_active.shape[-1]}'
                )
            t_scaled = t_active.detach().to(device=s_active.device, dtype=torch.float32) / temp
            s_scaled = s_active / temp
            kl_tok = stable_softmax.forward_kl(s_scaled, t_scaled, compute_dtype=torch.float32) * (temp * temp)
        else:
            assert t_ids is not None and t_logp is not None
            if tuple(t_ids.shape[:-1]) == lead:
                ids_active = t_ids[active_mask]
                logp_active = t_logp[active_mask]
                tail_active = None if t_tail is None else t_tail[active_mask]
            elif t_ids.ndim == 2 and t_ids.shape[0] == n_sup:
                ids_active = t_ids
                logp_active = t_logp
                tail_active = t_tail
            else:
                raise ValueError(
                    f'teacher_topk_ids shape {tuple(t_ids.shape)} matches neither lead {lead} nor supervised count {n_sup}'
                )
            ids_active = ids_active.detach().to(device=s_active.device, dtype=torch.long)
            logp_active = logp_active.detach().to(device=s_active.device, dtype=torch.float32)
            eff_use_topk_tail = (abs(temp - 1.0) <= 1e-6) if use_topk_tail is None else bool(use_topk_tail)
            if eff_use_topk_tail:
                if abs(temp - 1.0) > 1e-6:
                    raise ValueError(
                        f'use_topk_tail=True requires temperature == 1.0 (got {temp}); tail mass cannot be '
                        f'temperature-scaled without individual tail logits'
                    )
                t_tail_dev = (
                    None if tail_active is None
                    else tail_active.detach().to(device=s_active.device, dtype=torch.float32)
                )
                kl_tok = stable_softmax.topk_tail_divergence(
                    s_active, ids_active, logp_active, 'forward_kl', teacher_log_tail=t_tail_dev,
                )
            else:
                s_scaled = s_active / temp
                kl_tok = stable_softmax.forward_kl(
                    s_scaled,
                    logp_active / temp,
                    teacher_ids=ids_active,
                    compute_dtype=torch.float32,
                ) * (temp * temp)
        kl_loss = (kl_tok.to(torch.float32) * w_active).sum() / w_sum

    ce_tok = stable_softmax.cross_entropy(s_active, y_active, compute_dtype=torch.float32)
    ce_loss = (ce_tok.to(torch.float32) * w_active).sum() / w_sum

    if kw > 0.0 and cw > 0.0:
        total = kw * kl_loss + cw * ce_loss
    elif kw > 0.0:
        total = kw * kl_loss
    elif cw > 0.0:
        total = cw * ce_loss
    else:
        total = s_active.sum() * 0.0

    if not return_metrics:
        return total
    return total, {
        'total_loss': float(total.detach().item()),
        'kl_loss': float(kl_loss.detach().item()),
        'ce_loss': float(ce_loss.detach().item()),
        'supervised_tokens': n_sup,
        'weight_sum': float(w_sum.detach().item()),
    }


@dataclass
class KBDistillItem:
    """One program call site paired with its header ``init_block`` and optional KB-teacher sample."""
    site: dict[str, Any]
    init_block: Any
    sample: KBTeacherLogitSample | None = None
    program_id: str = ''
    scope: str = ''
    z_slots: torch.Tensor | None = None
    slot_valid: torch.Tensor | None = None
    slot_weights: torch.Tensor | None = None
    z_support: torch.Tensor | None = None
    w_support: torch.Tensor | None = None
    support_valid: torch.Tensor | None = None
    z_kb: torch.Tensor | None = None
    k_kb: torch.Tensor | None = None
    w_kb: torch.Tensor | None = None
    kb_valid: torch.Tensor | None = None
    log_sigma_kb: torch.Tensor | None = None
    extra_cores: dict[str, torch.Tensor] | None = None
    target_cores: dict[str, torch.Tensor] | None = None


def index_teacher_rows(rows) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any] | None]]:
    by_key: dict[str, dict[str, Any]] = {}
    by_header: dict[str, dict[str, Any] | None] = {}
    for row in rows:
        if row.get('key'):
            key = str(row['key'])
            if key in by_key:
                raise ValueError(f'duplicate prepared row key {key!r}')
            by_key[key] = row
        if row.get('header'):
            header = str(row['header'])
            by_header[header] = None if header in by_header else row
    return by_key, by_header


def resolve_teacher_site(engine, sites, sample, by_key, by_header) -> KBDistillItem:
    if sample.site is not None and 'state_id' in sample.site and 'graph' in sample.site:
        rec = engine.store.get_native_state(sample.site['state_id'])
        if rec is None:
            raise ValueError(f'sample {sample.sample_id!r} references missing native state {sample.site["state_id"]!r}')
        return KBDistillItem(
            site=sample.site,
            init_block=rec.block,
            sample=sample,
            program_id=sample.program_id,
            scope=sample.scope,
        )
    matched = None
    if sample.site_key:
        matched = by_key.get(sample.site_key)
    elif sample.header and sample.header in by_header:
        matched = by_header[sample.header]
    if matched is None:
        raise ValueError(
            f'sample {sample.sample_id!r} has no inline site and requires an unambiguous prepared row '
            f'(site_key={sample.site_key!r}, header_present={bool(sample.header)})'
        )
    site_dict = sites.row(matched)
    block = sites.block(matched)
    return KBDistillItem(
        site=site_dict,
        init_block=block,
        sample=sample,
        program_id=sample.program_id,
        scope=sample.scope,
    )


@dataclass(frozen=True)
class KBDistillConfig:
    """Hyperparameters and opt-outs for KB-teacher -> ``CompiledSiteHead`` distillation."""
    steps: int = 100
    lr: float = 5e-4
    basis_lr: float = 1e-4
    weight_decay: float = 0.01
    clip_grad_norm: float = 1.0
    temperature: float = DEFAULT_KL_TEMPERATURE
    kl_weight: float = DEFAULT_KL_WEIGHT
    ce_weight: float = DEFAULT_CE_WEIGHT
    adapter_distill_weight: float = 0.0
    use_topk_tail: bool = True
    allow_unverified_teacher: bool = False
    kv: bool = True
    adapter: bool = True
    apply_dropout: bool = False
    batch_size: int = 1
    seed: int = 0


@dataclass
class KBDistillStepTelemetry:
    """Per-step optimization metrics."""
    step: int
    total_loss: float
    kl_loss: float
    ce_loss: float
    adapter_distill_loss: float | None
    student_ce: float
    base_ce: float
    teacher_ce: float | None
    student_minus_base_nats: float
    teacher_recovery_frac: float | None
    grad_norm: float
    supervised_tokens: int


@dataclass
class KBDistillEvalReport:
    """Confirmation-split gate output verifying improvement over base, teacher recovery, and zero drift."""
    passed: bool
    base_ce: float
    student_ce: float
    teacher_ce: float | None
    student_minus_base_nats: float
    teacher_recovery_frac: float | None
    cross_program_drift: float | None
    num_confirm_items: int
    num_cross_program_items: int
    per_item: list[dict[str, Any]] = field(default_factory=list)
    failure_reasons: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            'passed': bool(self.passed),
            'base_ce': float(self.base_ce),
            'student_ce': float(self.student_ce),
            'teacher_ce': None if self.teacher_ce is None else float(self.teacher_ce),
            'student_minus_base_nats': float(self.student_minus_base_nats),
            'teacher_recovery_frac': (
                None if self.teacher_recovery_frac is None else float(self.teacher_recovery_frac)
            ),
            'cross_program_drift': self.cross_program_drift,
            'num_confirm_items': int(self.num_confirm_items),
            'num_cross_program_items': int(self.num_cross_program_items),
            'per_item': list(self.per_item),
            'failure_reasons': list(self.failure_reasons),
        }


@dataclass
class KBDistillResult:
    """Return value of ``distill_compiled_site_from_kb_teacher``."""
    history: list[KBDistillStepTelemetry]
    eval_report: KBDistillEvalReport | None
    best_step: int
    best_loss: float
    best_head_state: dict[str, torch.Tensor]
    best_basis_state: dict[str, torch.Tensor] | None
    config: KBDistillConfig


def _extract_graph_supervision(example) -> tuple[list[int], list[int], list[float], int]:
    """Extract supervised next-token query indices, target IDs, and weights matching ``data.native_graph``."""
    queries: list[int] = []
    targets: list[int] = []
    weights: list[float] = []
    for node, offset in zip(example.plan.invocations, example.plan.offsets):
        for local in range(1, len(node.token_ids)):
            target = offset + local
            w = float(example.target_weights[target])
            if w > 0.0:
                queries.append(target - 1)
                targets.append(int(node.token_ids[local]))
                weights.append(w)
    if not queries:
        raise ValueError('native graph contains no supervised own-token targets')
    return queries, targets, weights, int(example.plan.token_count)


def _align_sequence_tensor(
    tensor: torch.Tensor,
    query_ids: list[int],
    total_tokens: int,
    *,
    name: str,
) -> torch.Tensor:
    """Align a teacher tensor of shape ``(N_sup, ...)``, ``(S, ...)``, ``(S-1, ...)``, or ``(1, ..., ...)`` to ``query_ids``."""
    t = tensor
    if t.ndim >= 3 and t.shape[0] == 1:
        t = t[0]
    n_sup = len(query_ids)
    first = int(t.shape[0])
    if first == n_sup:
        return t
    if first in (total_tokens, total_tokens - 1):
        idx = torch.tensor(query_ids, device=t.device, dtype=torch.long)
        return t.index_select(0, idx)
    raise ValueError(
        f'{name} shape {tuple(tensor.shape)} does not match supervised count {n_sup} or sequence length {total_tokens}'
    )


def _resolve_teacher_targets(
    item: KBDistillItem,
    engine,
    *,
    teacher_fn: Callable[[KBDistillItem, Any], torch.Tensor | KBTeacherLogitSample] | None,
    query_ids: list[int],
    target_ids: list[int],
    graph_weights: list[float],
    total_tokens: int,
    allow_unverified_teacher: bool,
) -> dict[str, Any]:
    """Validate and align online or offline KB-teacher targets to the graph's supervised query positions."""
    sample = item.sample
    if sample is not None:
        validate_kb_teacher_sample(
            sample,
            expected_decoder_identity=engine.native_identity,
            allow_unverified_teacher=allow_unverified_teacher,
            require_targets=(teacher_fn is None),
        )

    dense_logits: torch.Tensor | None = None
    topk_ids: torch.Tensor | None = None
    topk_logp: torch.Tensor | None = None
    log_tail: torch.Tensor | None = None
    teacher_ce: float | None = None if sample is None else sample.teacher_ce

    if teacher_fn is not None:
        with torch.no_grad():
            out = teacher_fn(item, engine)
        if isinstance(out, KBTeacherLogitSample):
            validate_kb_teacher_sample(
                out,
                expected_decoder_identity=engine.native_identity,
                allow_unverified_teacher=allow_unverified_teacher,
                require_targets=True,
            )
            sample = out
            teacher_ce = out.teacher_ce
            dense_logits = None if out.teacher_logits is None else out.teacher_logits.detach()
            topk_ids = None if out.teacher_topk_ids is None else out.teacher_topk_ids.detach()
            topk_logp = None if out.teacher_topk_logprobs is None else out.teacher_topk_logprobs.detach()
            log_tail = None if out.teacher_log_tail is None else out.teacher_log_tail.detach()
        elif isinstance(out, torch.Tensor):
            dense_logits = out.detach()
        else:
            raise TypeError(
                f'teacher_fn must return a torch.Tensor or KBTeacherLogitSample, got {type(out).__name__}'
            )
    else:
        if sample is None:
            raise ValueError('KBDistillItem requires either sample or an online teacher_fn')
        dense_logits = None if sample.teacher_logits is None else sample.teacher_logits.detach()
        topk_ids = None if sample.teacher_topk_ids is None else sample.teacher_topk_ids.detach()
        topk_logp = None if sample.teacher_topk_logprobs is None else sample.teacher_topk_logprobs.detach()
        log_tail = None if sample.teacher_log_tail is None else sample.teacher_log_tail.detach()

    # Reconcile optional sample.labels & sample.token_weights (strictly intersecting masks, fail-closed on token mismatch).
    eff_labels = list(target_ids)
    eff_weights = list(graph_weights)
    if sample is not None and sample.labels is not None:
        slbl = sample.labels.detach().cpu().to(torch.long)
        if slbl.ndim == 2 and slbl.shape[0] == 1:
            slbl = slbl[0]
        if slbl.ndim != 1:
            raise ValueError(f'sample.labels must be 1D (or [1, S]), got shape {tuple(sample.labels.shape)}')
        if slbl.shape[0] == total_tokens:
            # Standard causal-LM label convention: position q+1 carries the target predicted at query q.
            aligned_lbl = [int(slbl[q + 1].item()) for q in query_ids]
        elif slbl.shape[0] == len(query_ids):
            aligned_lbl = [int(x) for x in slbl.tolist()]
        else:
            raise ValueError(
                f'sample.labels length {slbl.shape[0]} matches neither total_tokens {total_tokens} nor supervised count {len(query_ids)}'
            )
        for i, (s_tok, g_tok) in enumerate(zip(aligned_lbl, eff_labels)):
            if s_tok == -100:
                eff_labels[i] = -100
                eff_weights[i] = 0.0
            elif s_tok != g_tok:
                raise ValueError(
                    f'sample.labels token mismatch at supervised index {i}: sample={s_tok} != graph={g_tok}'
                )
    if sample is not None and sample.token_weights is not None:
        stw = sample.token_weights.detach().cpu().to(torch.float32)
        if stw.ndim == 2 and stw.shape[0] == 1:
            stw = stw[0]
        if stw.shape[0] == total_tokens:
            aligned_w = [float(stw[q + 1].item()) for q in query_ids]
        elif stw.shape[0] == len(query_ids):
            aligned_w = [float(x) for x in stw.tolist()]
        else:
            raise ValueError(
                f'sample.token_weights length {stw.shape[0]} matches neither total_tokens {total_tokens} nor supervised count {len(query_ids)}'
            )
        eff_weights = [gw * max(0.0, sw) for gw, sw in zip(eff_weights, aligned_w)]

    if dense_logits is not None:
        dense_logits = _align_sequence_tensor(dense_logits, query_ids, total_tokens, name='teacher_logits')
    if topk_ids is not None:
        topk_ids = _align_sequence_tensor(topk_ids, query_ids, total_tokens, name='teacher_topk_ids')
    if topk_logp is not None:
        topk_logp = _align_sequence_tensor(topk_logp, query_ids, total_tokens, name='teacher_topk_logprobs')
    if log_tail is not None:
        log_tail = _align_sequence_tensor(log_tail, query_ids, total_tokens, name='teacher_log_tail')

    # Compute exact teacher_ce if not already recorded on the sample.
    if teacher_ce is None:
        with torch.no_grad():
            lbl_t = torch.tensor(eff_labels, dtype=torch.long)
            w_t = torch.tensor(eff_weights, dtype=torch.float32)
            active = (lbl_t != -100) & (w_t > 0.0)
            if bool(active.any()):
                if dense_logits is not None:
                    z = dense_logits.detach().cpu().to(torch.float32)[active]
                    ce_tok = stable_softmax.cross_entropy(z, lbl_t[active], compute_dtype=torch.float32)
                    w_a = w_t[active]
                    teacher_ce = float((ce_tok * w_a).sum().item() / float(w_a.sum().clamp_min(1e-12).item()))
                elif topk_ids is not None and topk_logp is not None:
                    # Exact teacher NLL when every ground-truth supervised token is present in top-K.
                    ids_a = topk_ids.detach().cpu().to(torch.long)[active]
                    lp_a = topk_logp.detach().cpu().to(torch.float32)[active]
                    matches = ids_a == lbl_t[active].unsqueeze(-1)
                    if bool(matches.any(dim=-1).all()):
                        matched_lp = torch.where(matches, lp_a, torch.full_like(lp_a, float('-inf'))).max(dim=-1).values
                        w_a = w_t[active]
                        teacher_ce = float(((-matched_lp) * w_a).sum().item() / float(w_a.sum().clamp_min(1e-12).item()))

    return {
        'teacher_logits': dense_logits,
        'teacher_topk_ids': topk_ids,
        'teacher_topk_logprobs': topk_logp,
        'teacher_log_tail': log_tail,
        'labels': eff_labels,
        'weights': eff_weights,
        'teacher_ce': teacher_ce,
    }


def _run_site_graph_objective(
    engine,
    site: dict[str, Any],
    *,
    state_overrides: dict[str, Any] | None,
    adapter_id: str | None,
    leaves_override: dict[str, dict[str, torch.Tensor]] | None,
    objective_fn: Callable[[Any, Any, dict[str, Any]], Any],
    checkpoint_layers: bool = True,
):
    """Execute one site graph forward through the exact native actor/state plumbing used by ``compiled_site.site_loss``."""
    from ..data.native_graph import graph_loss, parse_graph

    example = parse_graph(site['graph'], tokenizer_fingerprint=engine.model_config['tokenizer_fingerprint'])
    expected_keys = DECODER_IDENTITY_KEYS
    imported: dict[str, Any] = {}
    input_identities: dict[str, dict[str, Any]] = {}
    for name, binding in example.external_states.items():
        record = engine.store.get_native_state(binding['id'])
        if record is None:
            raise ValueError(f'unknown external native state {binding["id"]}')
        block = record.block
        block.require_native(**engine.native_identity)
        if len(block.token_ids) != binding['token_count']:
            raise ValueError(f'external state token count changed for {name}')
        source_identity = {key: getattr(block, key) for key in expected_keys}
        if state_overrides is not None and binding['id'] in state_overrides:
            copied = state_overrides[binding['id']]
            copied.validate()
        else:
            copied = block
        imported[name] = copied
        input_identities[name] = source_identity

    prev_ckpt = getattr(engine.shared_model.port, 'checkpoint_layers', True)
    try:
        if adapter_id is None:
            return graph_loss(
                engine.shared_model,
                example,
                checkpoint_layers=checkpoint_layers,
                external_blocks=imported,
                external_identity=input_identities,
                objective=objective_fn,
            )

        from ..model.native_actor_graph import run_invocation_actors

        names = [node.name for node in example.plan.invocations]
        declarations = {names[0]: [{'id': adapter_id, 'scale': 1.0}]}
        source_names = {name: name for name in names}
        return run_invocation_actors(
            engine,
            names,
            declarations,
            lambda _bank: graph_loss(
                engine.shared_model,
                example,
                checkpoint_layers=checkpoint_layers,
                external_blocks=imported,
                external_identity=input_identities,
                objective=objective_fn,
            ),
            default=None,
            leaves=leaves_override,
            gradient_precision='fp32',
            source_names=source_names,
            track_adapter_cotangents=True,
        )
    finally:
        engine.shared_model.port.checkpoint_layers = prev_ckpt


@torch.no_grad()
def _frozen_base_logits_and_ce(engine, item: KBDistillItem) -> tuple[torch.Tensor, float, int]:
    """Run the untouched frozen backbone (NO compiled state override, NO adapter) and return ``(logits, ce, n_sup)``."""
    def _obj(model, example, result):
        query_ids, target_ids, weights, _ = _extract_graph_supervision(example)
        hidden = result['h_final'][0]
        q_idx = torch.tensor(query_ids, device=hidden.device, dtype=torch.long)
        logits = model.logits(hidden.index_select(0, q_idx)).detach().to(torch.float32)
        y = torch.tensor(target_ids, device=hidden.device, dtype=torch.long)
        w = torch.tensor(weights, device=hidden.device, dtype=torch.float32)
        ce_tok = stable_softmax.cross_entropy(logits, y, compute_dtype=torch.float32)
        ce = float((ce_tok * w).sum().item() / float(w.sum().clamp_min(1e-12).item()))
        return logits.cpu(), ce, len(query_ids)

    return _run_site_graph_objective(
        engine,
        item.site,
        state_overrides=None,
        adapter_id=None,
        leaves_override=None,
        objective_fn=_obj,
        checkpoint_layers=False,
    )


def kb_teacher_distill_step(
    engine,
    head: CompiledSiteHead,
    item: KBDistillItem,
    *,
    adapter_id: str,
    basis_module: LearnedBankBasis | None = None,
    teacher_fn: Callable[[KBDistillItem, Any], torch.Tensor | KBTeacherLogitSample] | None = None,
    temperature: float = DEFAULT_KL_TEMPERATURE,
    kl_weight: float = DEFAULT_KL_WEIGHT,
    ce_weight: float = DEFAULT_CE_WEIGHT,
    adapter_distill_weight: float = 0.0,
    adapter_target_cores: dict[str, torch.Tensor] | None = None,
    use_topk_tail: bool | None = None,
    allow_unverified_teacher: bool = False,
    kv: bool = True,
    adapter: bool = True,
    apply_dropout: bool = False,
    backward: bool = True,
    scale: float = 1.0,
) -> dict[str, Any]:
    """Compute one KB-teacher distillation step on ``head`` (+ optional ``basis_module``) with optional backward.

    Shared by both ``distill_compiled_site_from_kb_teacher`` and the opt-in ``run_t2`` hook.
    """
    init_vals = init_block_values(item.init_block)
    target_device = getattr(engine, 'device', None) or next(iter(init_vals.values())).device
    base_state_block = item.site.get('stub_block', item.init_block)
    grad_ctx = torch.enable_grad() if backward else torch.no_grad()

    with grad_ctx:
        compiled = head(
            init_vals,
            z_slots=item.z_slots,
            slot_valid=item.slot_valid,
            slot_weights=item.slot_weights,
            z_support=item.z_support,
            w_support=item.w_support,
            support_valid=item.support_valid,
            z_kb=item.z_kb,
            k_kb=item.k_kb,
            w_kb=item.w_kb,
            kb_valid=item.kb_valid,
            log_sigma_kb=item.log_sigma_kb,
            kv=kv,
            adapter=adapter,
            apply_dropout=apply_dropout,
        )
        cores_eff = compiled.cores if item.extra_cores is None else compose_site_cores(compiled.cores, item.extra_cores)
        state_id = item.site['state_id']
        state_overrides = {state_id: compiled_block(base_state_block, compiled.state_values, target_device)}
        coefficients = core_tensors(engine, adapter_id, cores_eff, device=target_device)
        leaves_override: dict[str, dict[str, torch.Tensor]] = {adapter_id: coefficients}
        if basis_module is not None:
            leaves_override[basis_module.basis_id] = basis_module.leaves_dict(device=target_device)

        eff_target_cores = item.target_cores if item.target_cores is not None else adapter_target_cores
        ad_w = float(adapter_distill_weight)
        ad_loss_tensor: torch.Tensor | None = None
        if ad_w > 0.0 and eff_target_cores is not None:
            ad_loss_tensor = adapter_distillation_loss(head, init_vals, eff_target_cores)

        def _objective(model, example, result):
            query_ids, target_ids, graph_weights, total_tokens = _extract_graph_supervision(example)
            resolved = _resolve_teacher_targets(
                item,
                engine,
                teacher_fn=teacher_fn,
                query_ids=query_ids,
                target_ids=target_ids,
                graph_weights=graph_weights,
                total_tokens=total_tokens,
                allow_unverified_teacher=allow_unverified_teacher,
            )
            hidden = result['h_final'][0]
            q_idx = torch.tensor(query_ids, device=hidden.device, dtype=torch.long)
            student_logits = model.logits(hidden.index_select(0, q_idx))
            lbl = torch.tensor(resolved['labels'], device=hidden.device, dtype=torch.long)
            tw = torch.tensor(resolved['weights'], device=hidden.device, dtype=torch.float32)
            loss, metrics = kb_teacher_kl_loss(
                student_logits,
                lbl,
                teacher_logits=resolved['teacher_logits'],
                teacher_topk_ids=resolved['teacher_topk_ids'],
                teacher_topk_logprobs=resolved['teacher_topk_logprobs'],
                teacher_log_tail=resolved['teacher_log_tail'],
                temperature=temperature,
                kl_weight=kl_weight,
                ce_weight=ce_weight,
                token_weights=tw,
                use_topk_tail=use_topk_tail,
                return_metrics=True,
            )
            total_loss = loss
            ad_val: float | None = None
            if ad_loss_tensor is not None:
                ad_val = float(ad_loss_tensor.detach().item())
                total_loss = total_loss + ad_w * ad_loss_tensor.to(device=total_loss.device, dtype=torch.float32)
            if backward and total_loss.requires_grad:
                (total_loss * float(scale)).backward()
            metrics['total_loss'] = float(total_loss.detach().item())
            metrics['adapter_distill_loss'] = ad_val
            metrics['teacher_ce'] = resolved['teacher_ce']
            if not backward:
                metrics['effective_labels'] = resolved['labels']
                metrics['effective_weights'] = resolved['weights']
            return metrics

        return _run_site_graph_objective(
            engine,
            item.site,
            state_overrides=state_overrides,
            adapter_id=adapter_id,
            leaves_override=leaves_override,
            objective_fn=_objective,
            checkpoint_layers=backward,
        )


def _compute_recovery_frac(base_ce: float, student_ce: float, teacher_ce: float | None) -> float | None:
    if teacher_ce is None or not math.isfinite(teacher_ce):
        return None
    denom = float(base_ce) - float(teacher_ce)
    if denom <= 0:
        return None
    return float((float(base_ce) - float(student_ce)) / denom)


@torch.no_grad()
def evaluate_kb_distillation(
    engine,
    head: CompiledSiteHead,
    confirm_items: Sequence[KBDistillItem],
    *,
    adapter_id: str,
    basis_module: LearnedBankBasis | None = None,
    teacher_fn: Callable[[KBDistillItem, Any], torch.Tensor | KBTeacherLogitSample] | None = None,
    cross_program_items: Sequence[KBDistillItem] | None = None,
    baseline_cross_logits: Sequence[torch.Tensor] | None = None,
    allow_unverified_teacher: bool = False,
    kv: bool = True,
    adapter: bool = True,
) -> KBDistillEvalReport:
    """Confirmation-split gate verifying:
      1. ``student_ce < base_ce`` (compiled site beats untouched frozen base on confirmation invocations),
      2. ``teacher_recovery_frac = (base_ce - student_ce) / (base_ce - teacher_ce) for positive teacher gains``, and
      3. ``cross_program_drift == 0.0`` (bit-exact zero drift when compiled site is not attached to other programs).
    """
    if not confirm_items:
        raise ValueError('evaluate_kb_distillation requires at least one confirmation item')

    was_training = head.training
    head.eval()
    try:
        total_weight = 0.0
        base_ce_sum = 0.0
        student_ce_sum = 0.0
        teacher_ce_sum = 0.0
        teacher_tokens = 0
        per_item: list[dict[str, Any]] = []

        for idx, item in enumerate(confirm_items):
            base_logits, _, _ = _frozen_base_logits_and_ce(engine, item)
            metrics = kb_teacher_distill_step(
                engine,
                head,
                item,
                adapter_id=adapter_id,
                basis_module=basis_module,
                teacher_fn=teacher_fn,
                kl_weight=(1.0 if (teacher_fn is not None or item.sample is not None) else 0.0),
                ce_weight=1.0,
                allow_unverified_teacher=allow_unverified_teacher,
                kv=kv,
                adapter=adapter,
                apply_dropout=False,
                backward=False,
            )
            student_ce_i = float(metrics['ce_loss'])
            teacher_ce_i = metrics.get('teacher_ce')
            tok_i = int(metrics['supervised_tokens'])
            weight = float(metrics['weight_sum'])
            if weight <= 0 or tok_i == 0:
                raise ValueError('confirmation item has no effective supervision')
            _, base_metrics = kb_teacher_kl_loss(
                base_logits, torch.tensor(metrics['effective_labels']),
                token_weights=torch.tensor(metrics['effective_weights']),
                kl_weight=0, ce_weight=1, return_metrics=True,
            )
            base_ce_i = base_metrics['ce_loss']
            total_weight += weight
            base_ce_sum += base_ce_i * weight
            student_ce_sum += student_ce_i * weight
            if teacher_ce_i is not None and math.isfinite(float(teacher_ce_i)):
                teacher_ce_sum += float(teacher_ce_i) * weight
                teacher_tokens += weight
            per_item.append({
                'index': idx,
                'program_id': item.program_id or (item.sample.program_id if item.sample is not None else ''),
                'scope': item.scope or (item.sample.scope if item.sample is not None else ''),
                'base_ce': base_ce_i,
                'student_ce': student_ce_i,
                'teacher_ce': teacher_ce_i,
                'student_minus_base_nats': student_ce_i - base_ce_i,
                'teacher_recovery_frac': _compute_recovery_frac(base_ce_i, student_ce_i, teacher_ce_i),
                'supervised_tokens': tok_i,
            })

        base_ce = base_ce_sum / total_weight
        student_ce = student_ce_sum / total_weight
        teacher_ce = teacher_ce_sum / total_weight if teacher_tokens == total_weight else None
        student_minus_base = student_ce - base_ce
        recovery = _compute_recovery_frac(base_ce, student_ce, teacher_ce)

        # Verify bit-exact zero cross-program drift when compiled site is NOT attached.
        drift_items = list(cross_program_items or ())
        if baseline_cross_logits is not None and len(baseline_cross_logits) != len(drift_items):
            raise ValueError('cross-program items and pre-training references must match')
        measured = bool(drift_items) and baseline_cross_logits is not None
        max_drift = 0.0 if measured else None
        programs = {i.program_id or (i.sample.program_id if i.sample else '') for i in confirm_items}
        for idx, item in enumerate(drift_items if measured else ()):
            program = item.program_id or (item.sample.program_id if item.sample else '')
            if not program or program in programs:
                raise ValueError('cross-program drift requires an independently identified program')
            detached_logits, _, _ = _frozen_base_logits_and_ce(engine, item)
            ref_logits = baseline_cross_logits[idx].detach().cpu().to(torch.float32)
            if detached_logits.shape != ref_logits.shape:
                raise ValueError(
                    f'cross-program logit shape mismatch at index {idx}: '
                    f'{tuple(detached_logits.shape)} != {tuple(ref_logits.shape)}'
                )
            diff = float((detached_logits - ref_logits).abs().max().item()) if detached_logits.numel() else 0.0
            if not math.isfinite(diff):
                raise ValueError('nonfinite cross-program logit difference')
            if diff > max_drift:
                max_drift = diff

        failures: list[str] = []
        if not (student_ce < base_ce):
            failures.append(
                f'confirmation student_ce ({student_ce:.6f}) >= base_ce ({base_ce:.6f})'
            )
        if not measured:
            failures.append('cross-program drift requires an independent program and pre-training reference')
        elif max_drift != 0.0:
            failures.append(f'cross_program_drift ({max_drift:.3e}) != 0.0')

        return KBDistillEvalReport(
            passed=(len(failures) == 0),
            base_ce=base_ce,
            student_ce=student_ce,
            teacher_ce=teacher_ce,
            student_minus_base_nats=student_minus_base,
            teacher_recovery_frac=recovery,
            cross_program_drift=max_drift,
            num_confirm_items=len(confirm_items),
            num_cross_program_items=len(drift_items) if measured else 0,
            per_item=per_item,
            failure_reasons=failures,
        )
    finally:
        head.train(was_training)


def distill_compiled_site_from_kb_teacher(
    engine,
    head: CompiledSiteHead,
    train_items: Sequence[KBDistillItem],
    *,
    adapter_id: str,
    basis_module: LearnedBankBasis | None = None,
    teacher_fn: Callable[[KBDistillItem, Any], torch.Tensor | KBTeacherLogitSample] | None = None,
    confirm_items: Sequence[KBDistillItem] | None = None,
    cross_program_items: Sequence[KBDistillItem] | None = None,
    config: KBDistillConfig | None = None,
    adapter_target_cores: dict[str, torch.Tensor] | None = None,
    optimizer: torch.optim.Optimizer | None = None,
    on_step: Callable[[KBDistillStepTelemetry], None] | None = None,
) -> KBDistillResult:
    """Distill a frozen-backbone KB-only SFT teacher into ``CompiledSiteHead`` (+ optional ``LearnedBankBasis``).

    Invariants enforced:
      - Explicitly freezes ``engine.shared_model`` (``requires_grad=False`` on every backbone parameter).
      - Keeps ``CompiledSiteHead`` (and optional ``LearnedBankBasis``) master weights in FP32.
      - Fails closed on ``decoder_identity`` mismatch or unverified teachers (``kb_swapped_minus_real_nats <= 0``)
        unless ``config.allow_unverified_teacher=True``.
      - Snapshots untouched frozen-backbone logits before distillation so ``evaluate_kb_distillation`` verifies
        bit-exact ``cross_program_drift == 0.0`` when the compiled site is detached.
    """
    cfg = config or KBDistillConfig()
    if not train_items:
        raise ValueError('distill_compiled_site_from_kb_teacher requires at least one train item')
    if int(cfg.steps) < 1:
        raise ValueError(f'config.steps must be >= 1, got {cfg.steps!r}')
    if int(cfg.batch_size) < 1:
        raise ValueError(f'config.batch_size must be >= 1, got {cfg.batch_size!r}')

    # 1. Fail-closed validation of all supplied offline samples up front (before touching weights or optimizer).
    for item in [*train_items, *(confirm_items or ())]:
        if item.sample is not None:
            validate_kb_teacher_sample(
                item.sample,
                expected_decoder_identity=engine.native_identity,
                allow_unverified_teacher=cfg.allow_unverified_teacher,
                require_targets=(teacher_fn is None),
            )

    def graph_lineage(item):
        graph = item.site['graph']
        content = {k: v for k, v in graph.items() if k not in ('id', 'split', 'source_groups')}
        fingerprint = hashlib.sha256(json.dumps(content, sort_keys=True, separators=(',', ':')).encode()).digest()
        return {key for key in (fingerprint, graph.get('id'), *(graph.get('source_groups') or ()),
                                item.sample.sample_id if item.sample else None) if key}

    training_ids = set().union(*(graph_lineage(item) for item in train_items))
    for item in [*(confirm_items or ()), *(cross_program_items or ())]:
        if training_ids.intersection(graph_lineage(item)):
            raise ValueError('confirmation graph overlaps training data')
    confirm_ids = set().union(*(graph_lineage(item) for item in confirm_items or ()))
    if any(confirm_ids.intersection(graph_lineage(item)) for item in cross_program_items or ()):
        raise ValueError('cross-program control overlaps confirmation data')

    # 2. Explicitly freeze the language backbone and enforce FP32 master weights on trainable compiler modules.
    backbone_param_ids: set[int] = set()
    for param in engine.shared_model.parameters():
        param.requires_grad_(False)
        backbone_param_ids.add(id(param))

    head.float()
    if basis_module is not None:
        basis_module.float()

    head_params = [p for p in head.parameters() if p.requires_grad]
    basis_params = [p for p in basis_module.parameters() if p.requires_grad] if basis_module is not None else []
    trainable_params = [*head_params, *basis_params]
    if not trainable_params:
        raise ValueError('no trainable parameters on CompiledSiteHead / LearnedBankBasis')
    for param in trainable_params:
        if id(param) in backbone_param_ids:
            raise RuntimeError('backbone parameter leaked into compiler distillation optimizer')
        if param.dtype != torch.float32:
            raise RuntimeError(f'compiler master weights must be FP32, got {param.dtype}')

    if optimizer is None:
        param_groups: list[dict[str, Any]] = [
            {'params': head_params, 'lr': float(cfg.lr), 'weight_decay': float(cfg.weight_decay)},
        ]
        if basis_params:
            param_groups.append(
                {'params': basis_params, 'lr': float(cfg.basis_lr), 'weight_decay': 0.0},
            )
        optimizer = torch.optim.AdamW(param_groups)
    else:
        for group in optimizer.param_groups:
            for param in group['params']:
                if id(param) in backbone_param_ids:
                    raise ValueError('supplied optimizer must not contain frozen backbone parameters')
                if param.dtype != torch.float32:
                    raise ValueError(f'supplied optimizer parameters must be FP32, got {param.dtype}')

    # 3. Snapshot baseline frozen-base CE on train_items and untouched cross-program logits for bit-exact drift proof.
    base_ce_by_idx: list[float] = []
    with torch.no_grad():
        for item in train_items:
            _, b_ce, _ = _frozen_base_logits_and_ce(engine, item)
            base_ce_by_idx.append(b_ce)

        drift_targets = list(cross_program_items or ())
        baseline_cross_logits: list[torch.Tensor] = [
            _frozen_base_logits_and_ce(engine, item)[0] for item in drift_targets
        ]

    # 4. FP32 distillation loop.
    rng = random.Random(int(cfg.seed))
    history: list[KBDistillStepTelemetry] = []
    best_loss = float('inf')
    best_step = 0
    best_head_state = {k: v.detach().cpu().clone() for k, v in head.state_dict().items()}
    best_basis_state = (
        None if basis_module is None
        else {k: v.detach().cpu().clone() for k, v in basis_module.state_dict().items()}
    )

    n_train = len(train_items)
    batch_sz = min(int(cfg.batch_size), n_train)
    head.train()
    for step_idx in range(1, int(cfg.steps) + 1):
        optimizer.zero_grad(set_to_none=True)
        if batch_sz == n_train:
            chosen = list(range(n_train))
        else:
            chosen = [rng.randrange(n_train) for _ in range(batch_sz)]

        inv_scale = 1.0 / float(len(chosen))
        total_loss_acc = 0.0
        kl_acc = 0.0
        ce_acc = 0.0
        base_ce_acc = 0.0
        teacher_ce_vals: list[float] = []
        ad_vals: list[float] = []
        tok_acc = 0

        for idx in chosen:
            metrics = kb_teacher_distill_step(
                engine,
                head,
                train_items[idx],
                adapter_id=adapter_id,
                basis_module=basis_module,
                teacher_fn=teacher_fn,
                temperature=cfg.temperature,
                kl_weight=cfg.kl_weight,
                ce_weight=cfg.ce_weight,
                adapter_distill_weight=cfg.adapter_distill_weight,
                adapter_target_cores=adapter_target_cores,
                use_topk_tail=cfg.use_topk_tail,
                allow_unverified_teacher=cfg.allow_unverified_teacher,
                kv=cfg.kv,
                adapter=cfg.adapter,
                apply_dropout=cfg.apply_dropout,
                backward=True,
                scale=inv_scale,
            )
            total_loss_acc += float(metrics['total_loss']) * inv_scale
            kl_acc += float(metrics['kl_loss']) * inv_scale
            ce_acc += float(metrics['ce_loss']) * inv_scale
            base_ce_acc += base_ce_by_idx[idx] * inv_scale
            if metrics.get('teacher_ce') is not None:
                teacher_ce_vals.append(float(metrics['teacher_ce']))
            if metrics.get('adapter_distill_loss') is not None:
                ad_vals.append(float(metrics['adapter_distill_loss']))
            tok_acc += int(metrics['supervised_tokens'])

        grad_norm = float(torch.nn.utils.clip_grad_norm_(trainable_params, float(cfg.clip_grad_norm)))
        optimizer.step()

        mean_teacher_ce = (sum(teacher_ce_vals) / len(teacher_ce_vals)) if teacher_ce_vals else None
        ad_mean = (sum(ad_vals) / len(ad_vals)) if ad_vals else None
        telem = KBDistillStepTelemetry(
            step=step_idx,
            total_loss=total_loss_acc,
            kl_loss=kl_acc,
            ce_loss=ce_acc,
            adapter_distill_loss=ad_mean,
            student_ce=ce_acc,
            base_ce=base_ce_acc,
            teacher_ce=mean_teacher_ce,
            student_minus_base_nats=ce_acc - base_ce_acc,
            teacher_recovery_frac=_compute_recovery_frac(base_ce_acc, ce_acc, mean_teacher_ce),
            grad_norm=grad_norm,
            supervised_tokens=tok_acc,
        )
        history.append(telem)
        if total_loss_acc < best_loss:
            best_loss = total_loss_acc
            best_step = step_idx
            best_head_state = {k: v.detach().cpu().clone() for k, v in head.state_dict().items()}
            best_basis_state = (
                None if basis_module is None
                else {k: v.detach().cpu().clone() for k, v in basis_module.state_dict().items()}
            )
        if on_step is not None:
            on_step(telem)

    # 5. Optional confirmation-split gate.
    eval_report: KBDistillEvalReport | None = None
    if confirm_items is not None:
        eval_report = evaluate_kb_distillation(
            engine,
            head,
            confirm_items,
            adapter_id=adapter_id,
            basis_module=basis_module,
            teacher_fn=teacher_fn,
            cross_program_items=cross_program_items,
            baseline_cross_logits=baseline_cross_logits,
            allow_unverified_teacher=cfg.allow_unverified_teacher,
            kv=cfg.kv,
            adapter=cfg.adapter,
        )

    return KBDistillResult(
        history=history,
        eval_report=eval_report,
        best_step=best_step,
        best_loss=best_loss,
        best_head_state=best_head_state,
        best_basis_state=best_basis_state,
        config=copy.deepcopy(cfg),
    )
