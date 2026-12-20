#!/usr/bin/env python3
"""Granite-Switch System-1 Decision Head Trainer & Split-Conformal Calibrator.

Trains a switchable low-rank Decision LoRA on LFM3 using single-token label prompts
(`A..Z`, `AA..ZZ`), random option-order permutation, and the margin + Brier calibrated
decision objective (`common/decision_objective.py`), then fits:
  1. NLL-minimizing scalar temperatures per option-count bucket (`2`, `3_5`, `6_10`, `11`).
  2. Split-conformal finite-sample margin threshold `tau_hat` guaranteeing fast-path
     error <= `alpha` on exchangeable held-out data.
  3. Exports adapter weights and `decision_head.json` for 4-engine parity serving.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np
import torch
import torch.nn.functional as F

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts' / 'neuralese_data')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.common.decision_objective import hidden_distillation_loss  # noqa: E402

OPTION_BUCKETS: tuple[str, ...] = ('2', '3_5', '6_10', '11')
DECISION_PROMPT_PREFIX = 'Answer this call now, without tools.'

_NON_TEXT_KEY_MARKERS: tuple[str, ...] = (
    'vision_tower.',
    'visual.',
    'multi_modal_projector.',
    'mm_projector.',
    'vision_model.',
)
_TEXT_PREFIXES: tuple[str, ...] = (
    'port.hf.',
    'base_model.model.',
    'model.language_model.',
    'language_model.model.',
    'language_model.',
    'model.',
)


def option_bucket(num_options: int) -> str:
    """Map option count K to its calibration bucket (matches ts-host `decisionOptionBucket`)."""
    k = int(num_options)
    if k <= 2:
        return '2'
    if k <= 5:
        return '3_5'
    if k <= 10:
        return '6_10'
    return '11'


def candidate_label_codes() -> list[str]:
    """Candidate ASCII label codes matching llama.cpp OPENJEV / GRANITE_SWITCH / PPLX_DECIDER."""
    letters = [chr(ord('A') + i) for i in range(26)]
    return letters + [a + b for a in letters for b in letters]


def _encode_single_text(tokenizer: Any, text: str) -> list[int]:
    """Encode ``text`` without special tokens across both HF tokenizers and minimal test stubs."""
    if hasattr(tokenizer, 'encode'):
        try:
            ids = tokenizer.encode(text, add_special_tokens=False)
        except TypeError:
            ids = tokenizer.encode(text)
        return [int(t) for t in ids]
    encoded = tokenizer(text, add_special_tokens=False)
    ids = encoded['input_ids'] if isinstance(encoded, dict) else encoded
    return [int(t) for t in ids]


def build_label_alphabet(tokenizer: Any, max_options: int = 255) -> list[tuple[str, int]]:
    """Return up to ``max_options`` unique single-token ``(code, token_id)`` pairs from ``A..Z``, ``AA..ZZ``."""
    if max_options < 1:
        raise ValueError(f'max_options must be >= 1, got {max_options}')
    unk_id = getattr(tokenizer, 'unk_token_id', None)
    pairs: list[tuple[str, int]] = []
    seen_ids: set[int] = set()
    for code in candidate_label_codes():
        ids = _encode_single_text(tokenizer, code)
        if len(ids) != 1:
            continue
        tok_id = int(ids[0])
        if unk_id is not None and tok_id == int(unk_id):
            continue
        if tok_id in seen_ids:
            continue
        seen_ids.add(tok_id)
        pairs.append((code, tok_id))
        if len(pairs) >= max_options:
            break
    return pairs


def _format_option_text(option: Any) -> str:
    return option if isinstance(option, str) else json.dumps(option, ensure_ascii=False)


def _label_code(entry: Any) -> str:
    return entry[0] if isinstance(entry, tuple) else str(entry)


def label_decision_prompt_text(options: Sequence[Any], labels: Sequence[Any]) -> str:
    """Prompt instruction asking for the single label token (matches ts-host `labelDecisionPrompt`)."""
    if len(options) > len(labels):
        raise ValueError(f'{len(options)} options exceed {len(labels)} available labels')
    lines = [f'{_label_code(labels[i])}: {_format_option_text(opt)}' for i, opt in enumerate(options)]
    return 'Answer this call now, without tools. Reply with ONLY the single option label and nothing else:\n' + '\n'.join(lines)


def render_label_decision_prompt(
    messages: Sequence[dict[str, Any]],
    options: Sequence[Any],
    labels: Sequence[Any],
    perm: Sequence[int] | None = None,
) -> tuple[list[dict[str, Any]], list[str], list[int]]:
    """Render a label-frame decision prompt with optional option-order permutation.

    ``perm[display_idx]`` is the canonical option index displayed at slot ``display_idx``.
    Returns ``(rendered_messages, used_label_codes, perm_list)``.
    If ``messages`` ends with a user message starting with the stock decision prompt lead,
    it is replaced in place; otherwise a new user message is appended.
    """
    k = len(options)
    if k < 2:
        raise ValueError(f'decision requires at least 2 options, got {k}')
    if len(labels) < k:
        raise ValueError(f'need at least {k} labels, got {len(labels)}')
    order = list(range(k)) if perm is None else [int(i) for i in perm]
    if sorted(order) != list(range(k)):
        raise ValueError(f'perm must be a permutation of 0..{k - 1}, got {order}')
    used_labels = [_label_code(labels[i]) for i in range(k)]
    ordered_options = [options[i] for i in order]
    prompt_text = label_decision_prompt_text(ordered_options, used_labels)

    rendered = [dict(m) for m in messages]
    if (
        rendered
        and rendered[-1].get('role') == 'user'
        and isinstance(rendered[-1].get('content'), str)
        and rendered[-1]['content'].startswith(DECISION_PROMPT_PREFIX)
    ):
        rendered[-1] = {**rendered[-1], 'content': prompt_text}
    else:
        rendered.append({'role': 'user', 'content': prompt_text})
    return rendered, used_labels, order


def _fit_scalar_temperature_variable_k(
    items: Sequence[tuple[torch.Tensor, int]],
    *,
    min_temp: float = 0.1,
    max_temp: float = 10.0,
    steps: int = 80,
) -> dict[str, float]:
    """Global 1D NLL minimization in log(T) over variable-K decision items."""
    if not items:
        return {'temperature': 1.0, 'n': 0, 'nll_before': 0.0, 'nll_after': 0.0}

    def _nll(temp: float) -> float:
        inv_t = 1.0 / float(temp)
        total = 0.0
        for logits, y in items:
            scaled = logits * inv_t
            total += float(F.cross_entropy(scaled.unsqueeze(0), torch.tensor([y], dtype=torch.long)).item())
        return total / len(items)

    with torch.no_grad():
        nll0 = _nll(1.0)
        lo_log = math.log(float(min_temp))
        hi_log = math.log(float(max_temp))
        grid_n = max(16, int(steps))
        grid = [lo_log + (hi_log - lo_log) * i / grid_n for i in range(grid_n + 1)]
        vals = [_nll(math.exp(g)) for g in grid]
        best_i = min(range(len(vals)), key=vals.__getitem__)
        a = grid[max(0, best_i - 1)]
        b = grid[min(len(grid) - 1, best_i + 1)]
        phi = (math.sqrt(5.0) - 1.0) / 2.0
        c = b - phi * (b - a)
        d = a + phi * (b - a)
        fc = _nll(math.exp(c))
        fd = _nll(math.exp(d))
        for _ in range(40):
            if fc < fd:
                b, d, fd = d, c, fc
                c = b - phi * (b - a)
                fc = _nll(math.exp(c))
            else:
                a, c, fc = c, d, fd
                d = a + phi * (b - a)
                fd = _nll(math.exp(d))
        t_final = min(float(max_temp), max(float(min_temp), math.exp(0.5 * (a + b))))
        nll1 = _nll(t_final)
        if nll1 > nll0:
            return {'temperature': 1.0, 'n': len(items), 'nll_before': nll0, 'nll_after': nll0}
        return {'temperature': t_final, 'n': len(items), 'nll_before': nll0, 'nll_after': nll1}


def fit_bucketed_temperatures_report(
    logits_list: Sequence[Sequence[float] | torch.Tensor | np.ndarray],
    targets_list: Sequence[int],
    *,
    min_temp: float = 0.1,
    max_temp: float = 10.0,
    steps: int = 80,
) -> tuple[dict[str, float], dict[str, Any]]:
    """Fit NLL-minimizing scalar temperature per option-count bucket and return detailed metrics."""
    if len(logits_list) != len(targets_list):
        raise ValueError('logits_list and targets_list must have equal length')
    all_items: list[tuple[torch.Tensor, int]] = []
    by_bucket: dict[str, list[tuple[torch.Tensor, int]]] = {b: [] for b in OPTION_BUCKETS}
    for raw_logits, target in zip(logits_list, targets_list):
        t = (raw_logits.detach().float().cpu() if torch.is_tensor(raw_logits)
             else torch.as_tensor(raw_logits, dtype=torch.float32))
        if t.ndim != 1 or t.numel() < 2:
            raise ValueError(f'each logits entry must be 1D with >= 2 options, got shape {tuple(t.shape)}')
        y = int(target)
        if not 0 <= y < t.numel():
            raise ValueError(f'target {y} out of range for {t.numel()} options')
        item = (t, y)
        all_items.append(item)
        by_bucket[option_bucket(t.numel())].append(item)

    global_fit = _fit_scalar_temperature_variable_k(all_items, min_temp=min_temp, max_temp=max_temp, steps=steps)
    temperatures: dict[str, float] = {}
    bucket_report: dict[str, Any] = {}
    for bucket in OPTION_BUCKETS:
        items = by_bucket[bucket]
        if items:
            fit = _fit_scalar_temperature_variable_k(items, min_temp=min_temp, max_temp=max_temp, steps=steps)
            temperatures[bucket] = fit['temperature']
            bucket_report[bucket] = fit
        else:
            temperatures[bucket] = global_fit['temperature']
            bucket_report[bucket] = {
                'temperature': global_fit['temperature'],
                'n': 0,
                'fallback': 'global',
                'nll_before': None,
                'nll_after': None,
            }
    return temperatures, {'global': global_fit, 'buckets': bucket_report}


def fit_bucketed_temperatures(
    logits_list: Sequence[Sequence[float] | torch.Tensor | np.ndarray],
    targets_list: Sequence[int],
    *,
    min_temp: float = 0.1,
    max_temp: float = 10.0,
    steps: int = 80,
) -> dict[str, float]:
    """Fit NLL-minimizing scalar temperature per option-count bucket (``'2'``, ``'3_5'``, ``'6_10'``, ``'11'``)."""
    temperatures, _ = fit_bucketed_temperatures_report(
        logits_list, targets_list, min_temp=min_temp, max_temp=max_temp, steps=steps
    )
    return temperatures


def fit_conformal_margin_threshold(
    probs_list: Sequence[Sequence[float] | torch.Tensor | np.ndarray],
    targets_list: Sequence[int],
    alpha: float = 0.02,
) -> dict[str, float | int]:
    """Compute the split-conformal finite-sample probability margin threshold ``tau_hat``.

    Under exchangeability, routing to the fast path iff ``p_(1) - p_(2) >= tau_hat`` satisfies the
    Conformal Risk Control finite-sample bound:
        E[ 1(p_(1) - p_(2) >= tau_hat and argmax(p) != y) ] <= alpha
    via ``(1 + sum_i 1(m_i >= tau_hat and err_i)) / (n_cal + 1) <= alpha``.
    """
    if len(probs_list) != len(targets_list) or len(probs_list) == 0:
        raise ValueError('probs_list and targets_list must be nonempty and equal length')
    if not (0.0 < float(alpha) < 1.0):
        raise ValueError(f'alpha must lie in (0, 1), got {alpha}')

    margins: list[float] = []
    errors: list[bool] = []
    for raw_probs, target in zip(probs_list, targets_list):
        p = (raw_probs.detach().float().cpu().tolist() if torch.is_tensor(raw_probs)
             else [float(x) for x in raw_probs])
        if len(p) < 2:
            raise ValueError(f'each probability vector needs >= 2 options, got {len(p)}')
        y = int(target)
        if not 0 <= y < len(p):
            raise ValueError(f'target {y} out of range for {len(p)} options')
        order = sorted(range(len(p)), key=p.__getitem__, reverse=True)
        pred = order[0]
        margin = float(p[order[0]] - p[order[1]])
        margins.append(margin)
        errors.append(pred != y)

    n = len(margins)
    error_margins = sorted((m for m, is_err in zip(margins, errors) if is_err), reverse=True)
    # Conformal Risk Control: (1 + settled_wrong) / (n + 1) <= alpha
    max_allowed_errors = int(math.floor(float(alpha) * (n + 1))) - 1
    if max_allowed_errors < 0:
        # Too few calibration examples to certify alpha even at 0 errors: abstain conservatively.
        tau_hat = 1.0 + 1e-6
    elif len(error_margins) <= max_allowed_errors:
        tau_hat = 0.0
    else:
        cutoff = error_margins[max_allowed_errors]
        tau_hat = cutoff + 1e-6 if cutoff >= 1.0 - 1e-6 else min(1.0, cutoff + 1e-6)

    settled_idx = [i for i, m in enumerate(margins) if m >= tau_hat]
    n_settled = len(settled_idx)
    settled_wrong = sum(1 for i in settled_idx if errors[i])
    coverage = n_settled / n
    empirical_error = settled_wrong / n
    settled_error = (settled_wrong / n_settled) if n_settled else 0.0
    finite_sample_bound = (1 + settled_wrong) / (n + 1)
    return {
        'threshold': float(tau_hat),
        'alpha': float(alpha),
        'coverage': float(coverage),
        'empirical_error': float(empirical_error),
        'settled_error': float(settled_error),
        'finite_sample_bound': float(finite_sample_bound),
        'n_cal': int(n),
        'n_settled': int(n_settled),
        'n_errors': int(len(error_margins)),
    }


def export_decision_head_config(
    path: str | os.PathLike[str],
    *,
    temperatures_by_options: dict[str, float],
    margin_threshold: float,
    fast_threshold: float = 0.85,
    adapter: str | None = None,
    labels: Sequence[str] | None = None,
    calibration_metrics: dict[str, Any] | None = None,
    mode: str = 'label',
    order_symmetric: bool = True,
    logit_margin_threshold: float | None = None,
) -> dict[str, Any]:
    """Write ``decision_head.json`` configuration sidecar for 4-engine parity serving."""
    payload: dict[str, Any] = {
        'schema': 'natlang.decision-head/1',
        'mode': str(mode),
        'temperaturesByOptions': {str(k): float(v) for k, v in temperatures_by_options.items()},
        'marginThreshold': float(margin_threshold),
        'fastThreshold': float(fast_threshold),
        'adapter': adapter,
        'labels': list(labels) if labels is not None else [],
        'orderSymmetric': bool(order_symmetric),
        'calibration_metrics': dict(calibration_metrics or {}),
    }
    if logit_margin_threshold is not None:
        payload['logitMarginThreshold'] = float(logit_margin_threshold)
    out_path = Path(path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    return payload


# --------------------------------------------------------------------------- LiquidAI/d1-2B Transfer & Distillation


def normalize_lfm3_weight_key(key: str) -> str | None:
    """Normalize an LFM3 text-backbone weight key across causal & multimodal wrappers.

    Strips optional wrapper prefixes (``port.hf.``, ``base_model.model.``,
    ``model.language_model.``, ``language_model.model.``, ``language_model.``, ``model.``)
    so ``LiquidAI/d1-2B`` (``model.language_model.layers.2.self_attn.q_proj.weight``) and
    ``Lfm3ForCausalLM`` (``model.layers.2.self_attn.q_proj.weight``) align 1-to-1.
    Returns ``None`` for vision tower / multimodal projector tensors.
    """
    k = str(key).strip()
    if not k:
        return None
    for non_text in _NON_TEXT_KEY_MARKERS:
        if non_text in k:
            return None
    changed = True
    while changed:
        changed = False
        for prefix in _TEXT_PREFIXES:
            if k.startswith(prefix):
                k = k[len(prefix):]
                changed = True
                break
    return k or None


def _ensure_weight_suffix(name: str) -> str:
    return name if name.endswith('.weight') else f'{name}.weight'


def _match_target_modules(
    canonical_keys: Sequence[str],
    target_modules: Sequence[str] | None,
) -> list[tuple[str, str]]:
    """Resolve ``target_modules`` against available canonical weight keys.

    Each item in ``target_modules`` may be:
      - an exact weight/module name (e.g. ``model.layers.2.self_attn.q_proj.weight`` or ``...q_proj``),
      - a canonical weight/module name (e.g. ``layers.2.self_attn.q_proj.weight``), or
      - a projection family suffix (e.g. ``self_attn.q_proj``, ``conv.in_proj``, ``feed_forward.w1``).

    Returns ordered ``[(requested_or_canonical_output_key, canonical_key)]``.
    """
    canon_set = set(canonical_keys)
    sorted_canon = sorted(canon_set)
    if target_modules is None:
        return [(ck, ck) for ck in sorted_canon]

    resolved: list[tuple[str, str]] = []
    seen_canon: set[str] = set()
    for raw_target in target_modules:
        c_raw = normalize_lfm3_weight_key(raw_target)
        if c_raw is None:
            continue
        c_weight = _ensure_weight_suffix(c_raw)
        if c_weight in canon_set:
            if c_weight not in seen_canon:
                seen_canon.add(c_weight)
                resolved.append((raw_target, c_weight))
            continue
        # Family suffix match: e.g. "self_attn.q_proj" -> "*.self_attn.q_proj.weight"
        suffix = '.' + c_weight.lstrip('.')
        matched_any = False
        for ck in sorted_canon:
            if ck == c_weight or ck.endswith(suffix):
                matched_any = True
                if ck not in seen_canon:
                    seen_canon.add(ck)
                    resolved.append((ck, ck))
        if not matched_any:
            # Keep unresolved exact target so caller's report flags missing keys explicitly
            resolved.append((raw_target, c_weight))
    return resolved


def svd_lora_from_weight_diff(
    base_state_dict: Mapping[str, torch.Tensor],
    target_state_dict: Mapping[str, torch.Tensor],
    target_modules: Sequence[str] | None,
    rank: int,
    alpha: float | None = None,
) -> tuple[dict[str, tuple[torch.Tensor, torch.Tensor]], dict[str, Any]]:
    """Compute FP32 low-rank SVD LoRA factors ``(A, B)`` from ``Delta = W_target - W_base``.

    Matches shared LFM3 text-backbone projections across prefix conventions (stripping
    ``model.language_model.`` / ``language_model.model.`` / ``model.`` while excluding vision
    tower weights), computes ``Delta = W_d1 - W_base`` in FP32, and extracts top-``rank``
    SVD factors scaled so ``(B @ A) * (alpha / rank) ≈ Delta`` with balanced factor norms:
        ``A[:r, :] = sqrt(S[:r] / scale) * Vh[:r, :]``   shape ``[rank, in_features]``
        ``B[:, :r] = U[:, :r] * sqrt(S[:r] / scale)``    shape ``[out_features, rank]``

    Returns ``(factors_by_key, report)`` where ``report`` includes per-module variance explained
    (``fro_ratio = ||Delta_r||_F / ||Delta||_F``, ``energy_ratio = ||Delta_r||_F^2 / ||Delta||_F^2``)
    and lists any missing keys or shape mismatches safely without crashing.
    """
    if int(rank) < 1:
        raise ValueError(f'rank must be >= 1, got {rank}')
    r_req = int(rank)
    eff_alpha = float(r_req if alpha is None else alpha)
    if not math.isfinite(eff_alpha) or eff_alpha <= 0.0:
        raise ValueError(f'alpha must be positive and finite, got {eff_alpha}')
    scale = eff_alpha / float(r_req)

    base_map: dict[str, torch.Tensor] = {}
    for k, v in base_state_dict.items():
        ck = normalize_lfm3_weight_key(k)
        if ck is not None and torch.is_tensor(v):
            base_map[ck] = v

    target_map: dict[str, torch.Tensor] = {}
    for k, v in target_state_dict.items():
        ck = normalize_lfm3_weight_key(k)
        if ck is not None and torch.is_tensor(v):
            target_map[ck] = v

    all_keys = sorted(set(base_map.keys()) | set(target_map.keys()))
    pairs = _match_target_modules(all_keys, target_modules)

    factors: dict[str, tuple[torch.Tensor, torch.Tensor]] = {}
    per_module: dict[str, dict[str, Any]] = {}
    missing_in_base: list[str] = []
    missing_in_target: list[str] = []
    shape_mismatches: dict[str, dict[str, Any]] = {}

    total_sq_delta = 0.0
    total_sq_approx = 0.0
    fro_ratios: list[float] = []

    with torch.no_grad():
        for out_key, ck in pairs:
            w_base = base_map.get(ck)
            w_target = target_map.get(ck)
            if w_base is None:
                missing_in_base.append(out_key)
                continue
            if w_target is None:
                missing_in_target.append(out_key)
                continue
            if w_base.ndim != 2 or w_target.ndim != 2 or tuple(w_base.shape) != tuple(w_target.shape):
                shape_mismatches[out_key] = {
                    'canonical_key': ck,
                    'base_shape': list(w_base.shape),
                    'target_shape': list(w_target.shape),
                }
                continue

            out_f, in_f = int(w_base.shape[0]), int(w_base.shape[1])
            delta = w_target.detach().to(device='cpu', dtype=torch.float32) - w_base.detach().to(device='cpu', dtype=torch.float32)
            delta_sq = float((delta * delta).sum().item())
            delta_fro = math.sqrt(delta_sq)

            a_mat = torch.zeros((r_req, in_f), dtype=torch.float32)
            b_mat = torch.zeros((out_f, r_req), dtype=torch.float32)

            if delta_fro == 0.0:
                r_used = 0
                approx_sq = 0.0
                approx_fro = 0.0
                residual_fro = 0.0
                fro_ratio = 1.0
                energy_ratio = 1.0
            else:
                u, s, vh = torch.linalg.svd(delta, full_matrices=False)
                r_used = min(r_req, int(s.numel()))
                s_top = s[:r_used].clamp_min(0.0)
                sqrt_s = torch.sqrt(s_top / scale)
                b_mat[:, :r_used] = u[:, :r_used] * sqrt_s.unsqueeze(0)
                a_mat[:r_used, :] = sqrt_s.unsqueeze(1) * vh[:r_used, :]
                approx_sq = float((s_top * s_top).sum().item())
                approx_fro = math.sqrt(approx_sq)
                residual_fro = math.sqrt(max(0.0, delta_sq - approx_sq))
                fro_ratio = min(1.0, approx_fro / delta_fro)
                energy_ratio = min(1.0, approx_sq / delta_sq)

            total_sq_delta += delta_sq
            total_sq_approx += approx_sq
            fro_ratios.append(fro_ratio)
            factors[out_key] = (a_mat, b_mat)
            per_module[out_key] = {
                'canonical_key': ck,
                'shape': [out_f, in_f],
                'rank': r_req,
                'rank_used': r_used,
                'delta_fro': delta_fro,
                'approx_fro': approx_fro,
                'residual_fro': residual_fro,
                'fro_ratio': fro_ratio,
                'energy_ratio': energy_ratio,
            }

    global_fro_ratio = (
        math.sqrt(total_sq_approx / total_sq_delta) if total_sq_delta > 0.0 else (1.0 if factors else 0.0)
    )
    global_energy_ratio = (
        (total_sq_approx / total_sq_delta) if total_sq_delta > 0.0 else (1.0 if factors else 0.0)
    )
    report: dict[str, Any] = {
        'rank': r_req,
        'alpha': eff_alpha,
        'scale': scale,
        'matched': len(factors),
        'total_requested': len(pairs),
        'missing_in_base': missing_in_base,
        'missing_in_target': missing_in_target,
        'shape_mismatches': shape_mismatches,
        'mean_fro_ratio': (sum(fro_ratios) / len(fro_ratios)) if fro_ratios else 0.0,
        'global_fro_ratio': min(1.0, global_fro_ratio),
        'global_energy_ratio': min(1.0, global_energy_ratio),
        'per_module': per_module,
    }
    return factors, report


def load_state_dict_from_dir(path: str | os.PathLike[str]) -> dict[str, torch.Tensor]:
    """Load a checkpoint state dict on CPU from a HF safetensors dir, single safetensors file, or PyTorch checkpoint."""
    p = Path(path)
    if p.is_file():
        if p.suffix == '.safetensors':
            from safetensors.torch import load_file
            return dict(load_file(str(p), device='cpu'))
        obj = torch.load(str(p), map_location='cpu', weights_only=False)
        if isinstance(obj, dict) and 'backbone_state' in obj and isinstance(obj['backbone_state'], dict):
            return dict(obj['backbone_state'])
        if isinstance(obj, dict) and 'state_dict' in obj and isinstance(obj['state_dict'], dict):
            return dict(obj['state_dict'])
        if isinstance(obj, dict):
            return obj
        raise ValueError(f'unsupported checkpoint object in {p}')

    if not p.is_dir():
        raise FileNotFoundError(f'checkpoint path does not exist: {p}')

    index_file = p / 'model.safetensors.index.json'
    if index_file.exists():
        from safetensors.torch import load_file
        index_data = json.loads(index_file.read_text(encoding='utf-8'))
        shard_files = sorted(set(index_data.get('weight_map', {}).values()))
        merged: dict[str, torch.Tensor] = {}
        for sf in shard_files:
            merged.update(load_file(str(p / sf), device='cpu'))
        return merged

    single_st = p / 'model.safetensors'
    if single_st.exists():
        from safetensors.torch import load_file
        return dict(load_file(str(single_st), device='cpu'))

    st_files = sorted(p.glob('*.safetensors'))
    if st_files:
        from safetensors.torch import load_file
        merged = {}
        for sf in st_files:
            merged.update(load_file(str(sf), device='cpu'))
        return merged

    for candidate in ('checkpoint.pt', 'pytorch_model.bin', 'model.pt'):
        cand = p / candidate
        if cand.exists():
            return load_state_dict_from_dir(cand)

    raise FileNotFoundError(f'no safetensors or PyTorch checkpoint weights found under {p}')


def apply_svd_lora_init(
    learner: Any,
    base_state_dict: Mapping[str, torch.Tensor],
    target_state_dict: Mapping[str, torch.Tensor],
    *,
    target_modules: Sequence[str] | None = None,
) -> dict[str, Any]:
    """Warm-start ``learner``'s FP32 LoRA leaves directly from SVD of ``W_target - W_base``."""
    requested = list(target_modules) if target_modules is not None else sorted(learner.target_map.keys())
    factors, report = svd_lora_from_weight_diff(
        base_state_dict,
        target_state_dict,
        requested,
        rank=learner.spec.rank,
        alpha=learner.spec.alpha,
    )
    applied = 0
    with torch.no_grad():
        for param_name, (layer_idx, _kind, short_name) in learner.target_map.items():
            pair = factors.get(param_name)
            if pair is None:
                ck = normalize_lfm3_weight_key(param_name)
                if ck is not None:
                    pair = factors.get(ck)
            if pair is None:
                continue
            a_mat, b_mat = pair
            leaf = getattr(learner.bundles[layer_idx], short_name)
            if tuple(leaf.a.shape) != tuple(a_mat.shape) or tuple(leaf.b.shape) != tuple(b_mat.shape):
                report['shape_mismatches'][param_name] = {
                    'leaf_a_shape': list(leaf.a.shape),
                    'svd_a_shape': list(a_mat.shape),
                    'leaf_b_shape': list(leaf.b.shape),
                    'svd_b_shape': list(b_mat.shape),
                }
                continue
            leaf.a.copy_(a_mat.to(device=leaf.a.device, dtype=leaf.a.dtype))
            leaf.b.copy_(b_mat.to(device=leaf.b.device, dtype=leaf.b.dtype))
            applied += 1
    report['applied_to_learner'] = applied
    return report


def blend_decision_target(
    hard_label: int | None,
    num_options: int,
    teacher_probs: Sequence[float] | None = None,
    *,
    base_probs: Sequence[float] | None = None,
    alpha: float = 0.5,
) -> list[float]:
    """Blend hard/base decision target with soft ``teacher_probabilities``:

        ``target = (1 - alpha) * hard_one_hot + alpha * norm(teacher_probs)``

    When ``teacher_probs`` is absent or ``alpha <= 0``, returns normalized ``base_probs``
    (if present) else ``hard_one_hot``.
    """
    k = int(num_options)
    if k < 2:
        raise ValueError(f'num_options must be >= 2, got {k}')
    if not math.isfinite(alpha) or not (0.0 <= float(alpha) <= 1.0):
        raise ValueError(f'teacher_distill_alpha must lie in [0, 1], got {alpha}')

    def _norm(vec: Sequence[float]) -> list[float]:
        vals = [float(x) for x in vec]
        if len(vals) != k or any(not math.isfinite(x) or x < 0.0 for x in vals) or sum(vals) <= 0.0:
            raise ValueError(f'invalid probability vector for {k} options: {vals!r}')
        s = sum(vals)
        return [x / s for x in vals]

    if hard_label is not None:
        lbl = int(hard_label)
        if not 0 <= lbl < k:
            raise ValueError(f'hard_label {lbl} out of range for {k} options')
        hard_vec = [1.0 if i == lbl else 0.0 for i in range(k)]
    else:
        hard_vec = None

    if teacher_probs is not None and float(alpha) > 0.0:
        t_vec = _norm(teacher_probs)
        anchor = hard_vec if hard_vec is not None else (_norm(base_probs) if base_probs is not None else t_vec)
        a = float(alpha)
        blended = [(1.0 - a) * h + a * t for h, t in zip(anchor, t_vec)]
        return _norm(blended)

    if base_probs is not None:
        return _norm(base_probs)
    if hard_vec is not None:
        return hard_vec
    raise ValueError('blend_decision_target requires hard_label, base_probs, or teacher_probs')


def extract_row_utilities(row: Mapping[str, Any]) -> list[float | None] | None:
    """Extract option-aligned finite utilities from ``row['utilities']`` or ``row['calibration']['utilities']``.

    Returns a list of length ``len(row['options'])`` containing finite floats or ``None`` for unavailable arms,
    or ``None`` if the row does not carry utilities.
    """
    raw_utilities = row.get('utilities')
    if raw_utilities is None and isinstance(row.get('calibration'), Mapping):
        raw_utilities = row['calibration'].get('utilities')
    if raw_utilities is None:
        return None

    options = list(row.get('options') or ())
    k = len(options)
    if k < 2:
        return None

    if isinstance(raw_utilities, Mapping):
        aligned_raw = [
            raw_utilities[opt] if opt in raw_utilities else raw_utilities.get(str(opt))
            for opt in options
        ]
    elif isinstance(raw_utilities, Sequence) and not isinstance(raw_utilities, (str, bytes)):
        if len(raw_utilities) != k:
            raise ValueError(f'utilities length {len(raw_utilities)} does not match {k} options')
        aligned_raw = list(raw_utilities)
    else:
        return None

    aligned: list[float | None] = []
    for val in aligned_raw:
        if val is None or isinstance(val, bool):
            aligned.append(None)
            continue
        try:
            fv = float(val)
        except (TypeError, ValueError):
            aligned.append(None)
            continue
        aligned.append(fv if math.isfinite(fv) else None)
    return aligned


def compute_ece(
    probs_list: Sequence[Sequence[float] | torch.Tensor | np.ndarray],
    targets_list: Sequence[int],
    *,
    n_bins: int = 10,
) -> float:
    """Compute top-1 Expected Calibration Error (ECE) over probability vectors and integer targets."""
    if not probs_list or len(probs_list) != len(targets_list):
        return 0.0
    bins_n = max(1, int(n_bins))
    confs: list[float] = []
    accs: list[float] = []
    for raw_probs, target in zip(probs_list, targets_list):
        p = (raw_probs.detach().float().cpu().tolist() if torch.is_tensor(raw_probs)
             else [float(x) for x in raw_probs])
        if not p:
            continue
        pred = max(range(len(p)), key=p.__getitem__)
        confs.append(float(p[pred]))
        accs.append(1.0 if pred == int(target) else 0.0)
    n = len(confs)
    if n == 0:
        return 0.0
    ece = 0.0
    for b in range(bins_n):
        lo = b / bins_n
        hi = (b + 1) / bins_n
        idx = [
            i for i, c in enumerate(confs)
            if (c >= lo if b == 0 else c > lo) and c <= hi
        ]
        if not idx:
            continue
        avg_conf = sum(confs[i] for i in idx) / len(idx)
        avg_acc = sum(accs[i] for i in idx) / len(idx)
        ece += (len(idx) / n) * abs(avg_acc - avg_conf)
    return float(ece)


def compute_utility_regret_metrics(
    rows: Sequence[Mapping[str, Any]],
    probs_or_logits_list: Sequence[Sequence[float] | torch.Tensor | np.ndarray],
    *,
    is_probs: bool = True,
    temperatures_by_options: Mapping[str, float] | None = None,
    eps: float = 1e-6,
) -> dict[str, Any] | None:
    """Compute mean utility regret (``max_available_utility - utility_of_chosen_arm``) and ``regret_rate``.

    Evaluated on all rows carrying valid ``utilities`` (either top-level or under ``calibration.utilities``).
    Returns ``None`` if no rows carry finite utilities.
    """
    if len(rows) != len(probs_or_logits_list):
        raise ValueError('rows and probs_or_logits_list must have equal length')
    n_utility_rows = 0
    regret_sum = 0.0
    n_regret = 0
    for row, raw_vec in zip(rows, probs_or_logits_list):
        aligned = extract_row_utilities(row)
        if aligned is None:
            continue
        finite_vals = [u for u in aligned if u is not None]
        if not finite_vals:
            continue
        vec = (raw_vec.detach().float().cpu() if torch.is_tensor(raw_vec)
               else torch.as_tensor(raw_vec, dtype=torch.float32))
        if not is_probs and temperatures_by_options is not None:
            temp = float(temperatures_by_options.get(option_bucket(vec.numel()), 1.0))
            if temp > 0.0 and math.isfinite(temp):
                vec = vec / temp
        pred = int(torch.argmax(vec).item())
        max_u = max(finite_vals)
        chosen_u = aligned[pred] if 0 <= pred < len(aligned) else None
        if chosen_u is None:
            chosen_u = min(0.0, min(finite_vals))
        regret = max(0.0, float(max_u - chosen_u))
        regret_sum += regret
        if regret > float(eps):
            n_regret += 1
        n_utility_rows += 1
    if n_utility_rows == 0:
        return None
    return {
        'n_utility_rows': int(n_utility_rows),
        'mean_utility_regret': float(regret_sum / n_utility_rows),
        'regret_rate': float(n_regret / n_utility_rows),
        'n_regret': int(n_regret),
    }


def compute_soft_utility_target(
    row: Mapping[str, Any],
    *,
    temperature: float = 0.15,
    hard_labels_only: bool = False,
) -> tuple[list[float] | None, float]:
    """Compute a normalized soft target distribution ``softmax(u_i / temperature)`` from per-option utilities.

    Reads ``row['utilities']`` (falling back to ``row['calibration']['utilities']``) as either a mapping
    ``{option_name: float | None}`` or an option-aligned sequence ``[float | None, ...]``.

    Returns ``(probs, utility_spread)`` where:
      - When ``>= 2`` finite utilities are present, ``temperature > 0``, and ``hard_labels_only`` is False:
        ``probs`` is ``softmax(u_i / temperature)`` over finite arms with exact ``0.0`` on unavailable/``None``
        arms, and ``utility_spread = max(u) - min(u)``.
      - Otherwise (absent utilities, ``< 2`` finite utilities, ``temperature <= 0``, or ``hard_labels_only=True``):
        ``(None, 0.0)`` so callers cleanly fall back to hard-label loss.
    """
    if hard_labels_only:
        return None, 0.0
    if temperature is None or not math.isfinite(float(temperature)) or float(temperature) <= 0.0:
        return None, 0.0

    aligned = extract_row_utilities(row)
    if aligned is None:
        return None, 0.0

    finite_vals = [v for v in aligned if v is not None]
    if len(finite_vals) < 2:
        return None, 0.0

    max_u = max(finite_vals)
    min_u = min(finite_vals)
    spread = float(max_u - min_u)
    temp = float(temperature)
    exps = [math.exp((v - max_u) / temp) if v is not None else 0.0 for v in aligned]
    denom = sum(exps)
    if not math.isfinite(denom) or denom <= 0.0:
        return None, spread
    probs = [(e / denom) if v is not None else 0.0 for e, v in zip(exps, aligned)]
    return probs, spread


# --------------------------------------------------------------------------- CLI training & calibration


def _load_decision_rows(jsonl_path: str | os.PathLike[str]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with open(jsonl_path, encoding='utf-8') as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            if 'messages' not in row or 'options' not in row:
                raise ValueError('each decision JSONL row must have "messages" and "options"')
            cal_utilities = (
                row['calibration'].get('utilities')
                if isinstance(row.get('calibration'), Mapping) else None
            )
            if row.get('utilities') is None and cal_utilities is not None:
                row['utilities'] = cal_utilities
            has_utilities = row.get('utilities') is not None
            if (
                'label' not in row
                and 'probabilities' not in row
                and 'teacher_probabilities' not in row
                and not has_utilities
            ):
                raise ValueError(
                    'each decision JSONL row must have "label", "probabilities", "teacher_probabilities", or "utilities"'
                )
            rows.append(row)
    return rows


def _row_to_label_chain(
    row: dict[str, Any],
    tokenizer: Any,
    alphabet: Sequence[tuple[str, int]],
    *,
    rng: random.Random | None = None,
    permute: bool = True,
    perm: Sequence[int] | None = None,
    teacher_distill_alpha: float = 0.5,
    include_teacher_hidden: bool = True,
    utility_temperature: float = 0.15,
    hard_labels_only: bool = False,
) -> dict[str, Any]:
    """Convert one verified decision row into a single-token label chain for ``exp0_sft.decision_backward``.

    When ``row`` carries per-option ``utilities`` (and ``hard_labels_only=False`` with ``utility_temperature > 0``),
    computes soft utility targets ``softmax(u_i / T)`` with exact ``0.0`` probability on unavailable/``None`` arms.
    When ``row`` carries ``teacher_probabilities`` and ``teacher_distill_alpha > 0``, blends
    ``(1 - alpha) * anchor + alpha * teacher_probs`` as the soft CE + Brier target while
    preserving the permuted ground-truth ``label`` for hinge margin and accuracy metrics.
    When ``row`` carries ``teacher_hidden`` / ``teacher_hidden_b64`` and ``include_teacher_hidden``,
    attaches the FP32 teacher vector for single-pass hidden-state feature distillation.
    """
    from score_decision_teacher import extract_row_teacher_hidden

    options = list(row['options'])
    k = len(options)
    if perm is not None:
        chosen_perm = [int(i) for i in perm]
    else:
        chosen_perm = list(range(k))
        if permute and rng is not None:
            rng.shuffle(chosen_perm)
    messages, _used_codes, perm = render_label_decision_prompt(row['messages'], options, alphabet, perm=chosen_perm)
    if hasattr(tokenizer, 'apply_chat_template'):
        try:
            prompt_text = tokenizer.apply_chat_template(
                messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
            )
        except TypeError:
            prompt_text = tokenizer.apply_chat_template(
                messages, tokenize=False, add_generation_prompt=True
            )
        if prompt_text.endswith('<think>'):
            prompt_text += '</think>'
    else:
        prompt_text = '\n'.join(f"{m['role']}: {m['content']}" for m in messages) + '\nassistant: '
    prompt_ids = _encode_single_text(tokenizer, prompt_text)

    base_probs_perm = (
        [float(row['probabilities'][orig_idx]) for orig_idx in perm]
        if row.get('probabilities') is not None else None
    )
    teacher_probs_perm = (
        [float(row['teacher_probabilities'][orig_idx]) for orig_idx in perm]
        if row.get('teacher_probabilities') is not None else None
    )
    soft_u_probs, utility_spread = compute_soft_utility_target(
        row,
        temperature=utility_temperature,
        hard_labels_only=hard_labels_only,
    )
    soft_u_probs_perm = (
        [float(soft_u_probs[orig_idx]) for orig_idx in perm]
        if soft_u_probs is not None else None
    )

    if row.get('label') is not None:
        orig_label = int(row['label'])
        hard_target_idx: int | None = perm.index(orig_label)
    elif soft_u_probs_perm is not None:
        hard_target_idx = max(range(k), key=soft_u_probs_perm.__getitem__)
    elif base_probs_perm is not None:
        hard_target_idx = max(range(k), key=base_probs_perm.__getitem__)
    elif teacher_probs_perm is not None:
        hard_target_idx = max(range(k), key=teacher_probs_perm.__getitem__)
    else:
        fallback_u, _ = compute_soft_utility_target(row, temperature=1.0, hard_labels_only=False)
        if fallback_u is not None:
            fallback_perm = [float(fallback_u[orig_idx]) for orig_idx in perm]
            hard_target_idx = max(range(k), key=fallback_perm.__getitem__)
        else:
            raise ValueError(f'decision row {row.get("id")!r} has no label, probabilities, or utilities')

    effective_base_probs = base_probs_perm if base_probs_perm is not None else soft_u_probs_perm
    use_soft_probs = (not hard_labels_only) and (
        (teacher_probs_perm is not None and float(teacher_distill_alpha) > 0.0)
        or (effective_base_probs is not None)
    )
    decision_meta: dict[str, Any] = {
        'options': [[int(alphabet[i][1])] for i in range(k)],
        'label': int(hard_target_idx),
    }
    if use_soft_probs:
        if (
            teacher_probs_perm is not None
            and float(teacher_distill_alpha) > 0.0
            and soft_u_probs_perm is not None
            and base_probs_perm is None
        ):
            decision_meta['probabilities'] = blend_decision_target(
                None,
                k,
                teacher_probs=teacher_probs_perm,
                base_probs=soft_u_probs_perm,
                alpha=teacher_distill_alpha,
            )
        else:
            decision_meta['probabilities'] = blend_decision_target(
                hard_target_idx,
                k,
                teacher_probs=teacher_probs_perm,
                base_probs=effective_base_probs,
                alpha=teacher_distill_alpha,
            )
        if soft_u_probs_perm is not None:
            decision_meta['utility_spread'] = float(utility_spread)
            decision_meta['soft_utility_target'] = True

    if include_teacher_hidden:
        th = extract_row_teacher_hidden(row)
        if th is not None:
            decision_meta['teacher_hidden'] = th

    chosen_token = int(alphabet[int(hard_target_idx)][1])
    full_ids = np.asarray(prompt_ids + [chosen_token], dtype=np.int64)
    return {
        'ids': full_ids,
        'segs': [(len(prompt_ids), 1, {'id': row.get('id', 'decision'), 'sample': np.asarray([chosen_token], np.int64)})],
        'decision': decision_meta,
        'decision_objective': True,
        'decision_reasoning': 0,
    }


def build_paired_order_chains(
    batch_rows: Sequence[dict[str, Any]],
    tokenizer: Any,
    alphabet: Sequence[tuple[str, int]],
    *,
    rng: random.Random | None = None,
    permute: bool = True,
    paired_reverse_order: bool = True,
    teacher_distill_alpha: float = 0.5,
    include_teacher_hidden: bool = True,
    utility_temperature: float = 0.15,
    hard_labels_only: bool = False,
) -> list[dict[str, Any]]:
    """Build decision-head training chains for a batch, optionally pairing every row with its reversed
    option ordering in the SAME gradient step so positional/order bias cancels directly."""
    chains: list[dict[str, Any]] = []
    for row in batch_rows:
        k = len(row['options'])
        perm = list(range(k))
        if permute and rng is not None:
            rng.shuffle(perm)
        chains.append(
            _row_to_label_chain(
                row,
                tokenizer,
                alphabet,
                rng=None,
                permute=False,
                perm=perm,
                teacher_distill_alpha=teacher_distill_alpha,
                include_teacher_hidden=include_teacher_hidden,
                utility_temperature=utility_temperature,
                hard_labels_only=hard_labels_only,
            )
        )
        if paired_reverse_order and k >= 2:
            rev_perm = list(reversed(perm))
            chains.append(
                _row_to_label_chain(
                    row,
                    tokenizer,
                    alphabet,
                    rng=None,
                    permute=False,
                    perm=rev_perm,
                    teacher_distill_alpha=teacher_distill_alpha,
                    include_teacher_hidden=include_teacher_hidden,
                    utility_temperature=utility_temperature,
                    hard_labels_only=hard_labels_only,
                )
            )
    return chains


def _evaluate_calibration_logits(
    model: Any,
    forward: Any,
    rows: Sequence[dict[str, Any]],
    tokenizer: Any,
    alphabet: Sequence[tuple[str, int]],
    *,
    order_symmetric: bool = True,
) -> tuple[list[torch.Tensor], list[int]]:
    """Forward scoring over calibration rows (canonical option order).

    When ``order_symmetric=True``, averages forward and inverse-remapped reversed logits
    ``0.5 * (fwd + rev)`` so temperature and split-conformal thresholds match 2-pass symmetric serving.
    """
    device = model.lm_head.weight.device
    logits_list: list[torch.Tensor] = []
    targets_list: list[int] = []
    is_fast = getattr(model, '_lfm3_fast', None) is not None
    with torch.no_grad():
        for row in rows:
            k = len(row['options'])
            chain_fwd = _row_to_label_chain(
                row, tokenizer, alphabet, permute=False, perm=list(range(k)),
                teacher_distill_alpha=0.0, include_teacher_hidden=False,
                hard_labels_only=True,
            )
            prompt_len = chain_fwd['segs'][0][0]
            prompt_ids = torch.from_numpy(chain_fwd['ids'][:prompt_len]).to(device)
            h = forward(model, prompt_ids, [prompt_len]) if is_fast else forward(model, prompt_ids)
            last_h = h[prompt_len - 1:prompt_len]
            row_logits = (last_h.float() @ model.lm_head.weight.float().T)[0]
            opt_ids = torch.tensor([ids[0] for ids in chain_fwd['decision']['options']], dtype=torch.long, device=device)
            fwd_vec = row_logits[opt_ids].cpu()
            if order_symmetric and k >= 2:
                rev_perm = list(reversed(range(k)))
                chain_rev = _row_to_label_chain(
                    row, tokenizer, alphabet, permute=False, perm=rev_perm,
                    teacher_distill_alpha=0.0, include_teacher_hidden=False,
                    hard_labels_only=True,
                )
                r_len = chain_rev['segs'][0][0]
                r_ids = torch.from_numpy(chain_rev['ids'][:r_len]).to(device)
                rh = forward(model, r_ids, [r_len]) if is_fast else forward(model, r_ids)
                r_last = rh[r_len - 1:r_len]
                r_logits = (r_last.float() @ model.lm_head.weight.float().T)[0]
                r_opt_ids = torch.tensor([ids[0] for ids in chain_rev['decision']['options']], dtype=torch.long, device=device)
                # Inverse-remap reversed display order back to canonical option order.
                rev_disp = r_logits[r_opt_ids].cpu()
                rev_canon = torch.empty_like(rev_disp)
                for disp_idx, canon_idx in enumerate(rev_perm):
                    rev_canon[canon_idx] = rev_disp[disp_idx]
                logits_list.append(0.5 * (fwd_vec + rev_canon))
            else:
                logits_list.append(fwd_vec)
            targets_list.append(int(chain_fwd['decision']['label']))
    return logits_list, targets_list


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description='Train a switchable Granite-Switch Decision Head LoRA and conformal calibrator.')
    p.add_argument('--checkpoint', required=True, help='Starting LFM3 checkpoint directory or file')
    p.add_argument('--base', required=True, help='Base HF model directory (config + tokenizer)')
    p.add_argument('--train-jsonl', required=True, help='Verified decision rows JSONL')
    p.add_argument('--cal-jsonl', default=None, help='Held-out calibration JSONL (optional; else split from train)')
    p.add_argument('--cal-fraction', type=float, default=0.15, help='Calibration holdout fraction when --cal-jsonl omitted')
    p.add_argument('--row-level-cal-split', action='store_true', default=False,
                   help='Opt-out: split individual rows instead of keeping tasks and source groups disjoint across train/cal')
    p.add_argument('--out-dir', required=True, help='Output directory for LoRA weights and decision_head.json')
    p.add_argument('--lora-rank', type=int, default=16, help='Decision Head LoRA rank (default 16)')
    p.add_argument('--lora-alpha', type=float, default=None, help='Decision Head LoRA alpha (default = rank)')
    p.add_argument('--init-lora-from-diff', nargs=2, metavar=('BASE_DIR', 'D1_DIR'), default=None,
                   help='Warm-start Decision LoRA via FP32 SVD of (W_d1 - W_base) from BASE_DIR and D1_DIR')
    p.add_argument('--lr', type=float, default=1e-4, help='Peak learning rate (default 1e-4)')
    p.add_argument('--lr-schedule', choices=('cosine', 'constant'), default='cosine',
                   help='Learning-rate schedule across steps (default: cosine)')
    p.add_argument('--warmup-ratio', type=float, default=0.05,
                   help='Linear warmup fraction of total steps (default 0.05)')
    p.add_argument('--min-lr-ratio', type=float, default=0.05,
                   help='Cosine decay floor as fraction of peak LR (default 0.05)')
    p.add_argument('--weight-decay', type=float, default=0.0,
                   help='AdamW weight decay on LoRA parameters (default 0.0)')
    p.add_argument('--epochs', type=int, default=2, help='Training epochs (default 2)')
    p.add_argument('--max-steps', type=int, default=0, help='Optional max optimizer steps (0 = full epochs)')
    p.add_argument('--batch-size', type=int, default=8, help='Decisions per optimizer step (default 8)')
    p.add_argument('--pack-tokens', type=int, default=16384, help='Packed tokens budget per forward')
    p.add_argument('--activation-gb', type=float, default=20.0, help='Activation checkpointing budget in GiB')
    p.add_argument('--margin-weight', type=float, default=0.25, help='Hinge logit-margin loss weight (default 0.25; 0 opts out)')
    p.add_argument('--margin-target', type=float, default=2.0, help='Hinge logit-margin target in nats (default 2.0)')
    p.add_argument('--soft-margin-mode', choices=('scale_by_gap', 'off', 'raw'), default='scale_by_gap',
                   help='Hinge margin policy on soft targets: scale_by_gap (default), off, or raw (legacy)')
    p.add_argument('--brier-weight', type=float, default=0.10, help='Brier calibration loss weight (default 0.10; 0 opts out)')
    p.add_argument('--teacher-distill-alpha', type=float, default=0.5,
                   help='Soft-probability distillation blend weight when row has teacher_probabilities (default 0.5; 0 opts out)')
    p.add_argument('--utility-temperature', type=float, default=0.15,
                   help='Softmax temperature for continuous per-option utilities (default 0.15; <=0 falls back to hard labels)')
    p.add_argument('--hard-labels-only', action='store_true', default=False,
                   help='Opt-out: train with hard integer labels instead of soft utility targets (default: False)')
    p.add_argument('--hidden-distill-weight', type=float, default=0.1,
                   help='Final-layer hidden-state distillation weight when rows carry teacher_hidden[_b64] '
                        '(default 0.1; auto-no-op when rows lack hidden tensors; 0.0 opts out)')
    p.add_argument('--permute-options', action=argparse.BooleanOptionalAction, default=True,
                   help='Randomly permute option order on every training example (default: True)')
    p.add_argument('--paired-reverse-order', action=argparse.BooleanOptionalAction, default=True,
                   help='Pair every multi-option training row with its reversed option order in the same optimizer step '
                        'to directly suppress position/order bias (default: True; --no-paired-reverse-order opts out)')
    p.add_argument('--alpha', type=float, default=0.02, help='Split-conformal fast-path error bound (default 0.02)')
    p.add_argument('--fast-threshold', type=float, default=0.85, help='Minimum calibrated top-1 probability (default 0.85)')
    p.add_argument('--order-symmetric', action=argparse.BooleanOptionalAction, default=True,
                   help='Enable orderSymmetric calibration & export in decision_head.json (default: on; --no-order-symmetric opts out)')
    p.add_argument('--adapter-name', default='decision-head', help='Logical adapter cell ID recorded in decision_head.json')
    p.add_argument('--max-options', type=int, default=255, help='Maximum single-token labels to extract (default 255)')
    p.add_argument('--export-peft', action=argparse.BooleanOptionalAction, default=True,
                   help='Also export HF PEFT adapter directory (out-dir/peft) for SGLang/PEFT parity (default: True)')
    p.add_argument('--export-gguf', action=argparse.BooleanOptionalAction, default=True,
                   help='Also export GGUF LoRA (out-dir/decision_lora.gguf) for llama-server/wllama parity (default: True)')
    p.add_argument('--gguf-outtype', default='f16', choices=('f32', 'f16', 'bf16'),
                   help='GGUF LoRA weight dtype (default: f16)')
    p.add_argument('--seed', type=int, default=42)
    return p.parse_args(argv)


def export_decision_lora_formats(
    out_dir: str | os.PathLike[str],
    base_dir: str | os.PathLike[str],
    *,
    export_peft: bool = True,
    export_gguf: bool = True,
    gguf_outtype: str = 'f16',
) -> dict[str, Any]:
    """Export trained ``decision_lora.safetensors`` to HF PEFT (SGLang) and GGUF LoRA (llama-server/wllama)."""
    import subprocess
    from safetensors import safe_open
    from safetensors.torch import save_file

    run_dir = Path(out_dir)
    lora_path = run_dir / 'decision_lora.safetensors'
    meta_path = run_dir / 'decision_lora_meta.json'
    if not lora_path.is_file() or not meta_path.is_file():
        raise FileNotFoundError(f'missing decision_lora.safetensors or decision_lora_meta.json in {run_dir}')
    meta = json.loads(meta_path.read_text(encoding='utf-8'))
    spec = meta.get('spec') or {}
    rank = int(spec['rank'])
    alpha = float(spec.get('alpha') if spec.get('alpha') is not None else rank)

    result: dict[str, Any] = {'peft_dir': None, 'gguf_path': None}
    peft_dir = run_dir / 'peft'
    if export_peft or export_gguf:
        peft_dir.mkdir(parents=True, exist_ok=True)
        peft_tensors: dict[str, torch.Tensor] = {}
        target_modules: set[str] = set()
        with safe_open(str(lora_path), framework='pt', device='cpu') as f:
            for k in f.keys():
                if k.startswith('lora_A.'):
                    mod = k[len('lora_A.'):]
                    if mod.endswith('.weight'):
                        mod = mod[:-len('.weight')]
                    peft_tensors[f'base_model.model.{mod}.lora_A.weight'] = f.get_tensor(k).contiguous()
                    target_modules.add(mod)
                elif k.startswith('lora_B.'):
                    mod = k[len('lora_B.'):]
                    if mod.endswith('.weight'):
                        mod = mod[:-len('.weight')]
                    peft_tensors[f'base_model.model.{mod}.lora_B.weight'] = f.get_tensor(k).contiguous()
                    target_modules.add(mod)
        save_file(peft_tensors, str(peft_dir / 'adapter_model.safetensors'))
        cfg = {
            'peft_type': 'LORA',
            'task_type': 'CAUSAL_LM',
            'base_model_name_or_path': str(base_dir),
            'r': rank,
            'lora_alpha': alpha,
            'target_modules': sorted(target_modules),
            'lora_dropout': 0.0,
            'bias': 'none',
            'fan_in_fan_out': False,
            'inference_mode': True,
        }
        (peft_dir / 'adapter_config.json').write_text(json.dumps(cfg, indent=2) + '\n', encoding='utf-8')
        result['peft_dir'] = str(peft_dir)
        result['peft_tensors'] = len(peft_tensors)
        result['peft_modules'] = len(target_modules)

    if export_gguf:
        candidates = [
            REPO / 'vendor' / 'llama.cpp' / 'convert_lora_to_gguf.py',
            REPO.parent / 'llama.cpp-neuralese' / 'convert_lora_to_gguf.py',
        ]
        converter = next((p for p in candidates if p.is_file()), None)
        if converter is None:
            result['gguf_skipped'] = 'convert_lora_to_gguf.py not found'
        else:
            gguf_out = run_dir / 'decision_lora.gguf'
            env = {
                **os.environ,
                'PYTHONPATH': os.pathsep.join([
                    str(converter.parent),
                    str(converter.parent / 'gguf-py'),
                    os.environ.get('PYTHONPATH', ''),
                ]),
            }
            proc = subprocess.run(
                [
                    sys.executable, str(converter),
                    '--outtype', str(gguf_outtype),
                    '--outfile', str(gguf_out),
                    '--base', str(base_dir),
                    str(peft_dir),
                ],
                capture_output=True,
                text=True,
                env=env,
            )
            if proc.returncode != 0:
                raise RuntimeError(f'GGUF LoRA export failed (rc={proc.returncode}): {proc.stderr[-1000:]}')
            result['gguf_path'] = str(gguf_out)
            result['gguf_bytes'] = int(gguf_out.stat().st_size)
    return result


def _row_group_tokens(row: Mapping[str, Any], idx: int) -> list[str]:
    """Extract task/source-group identity tokens so forks from the same task or group stay together across splits."""
    tokens: list[str] = []
    meta = row.get('meta') if isinstance(row.get('meta'), Mapping) else {}
    curriculum = row.get('curriculum') if isinstance(row.get('curriculum'), Mapping) else {}
    meta_curr = meta.get('curriculum') if isinstance(meta.get('curriculum'), Mapping) else {}

    for container in (row, meta):
        for key in ('task_id', 'parent_task_id', 'base_task_id', 'episode_key', 'fork_group', 'split_group', 'group_id'):
            val = container.get(key)
            if isinstance(val, str) and val.strip():
                tokens.append(f'{key}:{val.strip()}')
        for key in ('source_groups', 'source_ids'):
            vals = container.get(key)
            if isinstance(vals, (list, tuple, set)):
                for item in vals:
                    if isinstance(item, str) and item.strip():
                        tokens.append(f'{key}:{item.strip()}')
            elif isinstance(vals, str) and vals.strip():
                tokens.append(f'{key}:{vals.strip()}')
    for curr in (curriculum, meta_curr):
        sg = curr.get('split_group')
        if isinstance(sg, str) and sg.strip():
            tokens.append(f'split_group:{sg.strip()}')

    if not tokens:
        rid = row.get('id')
        if isinstance(rid, str) and rid.strip():
            # Strip fork/call suffixes such as ":fork-3" or "#call-2" when explicit task_id is absent.
            base_id = rid.strip().split('#', 1)[0].split('::', 1)[0]
            tokens.append(f'id:{base_id}')
        else:
            tokens.append(f'row:{idx}')
    return tokens


def split_train_cal_rows(
    all_rows: Sequence[dict[str, Any]],
    cal_fraction: float,
    rng: random.Random,
    *,
    row_level: bool = False,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Split rows into ``(train_rows, cal_rows, info)``.

    By default (`row_level=False`), builds connected components over shared ``task_id`` / ``source_groups`` /
    ``split_group`` / ``episode_key`` tokens via Union-Find so forks from the same task or source group never
    straddle train and calibration.
    """
    n = len(all_rows)
    if n < 2:
        raise ValueError('not enough rows for calibration split')
    target_cal = max(1, int(round(n * float(cal_fraction))))
    if row_level:
        shuffled = list(all_rows)
        rng.shuffle(shuffled)
        cal_rows = shuffled[:target_cal]
        train_rows = shuffled[target_cal:]
        if not train_rows or not cal_rows:
            raise ValueError('not enough rows after calibration split')
        return train_rows, cal_rows, {
            'mode': 'row_level',
            'total_rows': n,
            'train_rows': len(train_rows),
            'cal_rows': len(cal_rows),
        }

    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    token_owner: dict[str, int] = {}
    for idx, row in enumerate(all_rows):
        for tok in _row_group_tokens(row, idx):
            prev = token_owner.get(tok)
            if prev is None:
                token_owner[tok] = idx
            else:
                union(prev, idx)

    comp_map: dict[int, list[int]] = {}
    for idx in range(n):
        comp_map.setdefault(find(idx), []).append(idx)
    components = list(comp_map.values())
    if len(components) < 2:
        raise ValueError(
            'group-disjoint calibration split requires >=2 distinct task/source groups '
            '(pass --cal-jsonl or --row-level-cal-split to opt out)'
        )

    rng.shuffle(components)
    cal_indices: list[int] = []
    train_indices: list[int] = []
    cal_groups = 0
    for comp_idx, comp in enumerate(components):
        remaining_groups = len(components) - comp_idx - 1
        if len(cal_indices) < target_cal and (len(train_indices) > 0 or remaining_groups >= 1):
            cal_indices.extend(comp)
            cal_groups += 1
        else:
            train_indices.extend(comp)
    if not train_indices or not cal_indices:
        raise ValueError('not enough groups after group-disjoint calibration split')

    train_rows = [all_rows[i] for i in train_indices]
    cal_rows = [all_rows[i] for i in cal_indices]
    return train_rows, cal_rows, {
        'mode': 'group_disjoint',
        'total_rows': n,
        'total_groups': len(components),
        'train_groups': len(components) - cal_groups,
        'cal_groups': cal_groups,
        'train_rows': len(train_rows),
        'cal_rows': len(cal_rows),
    }


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    arg_list = list(sys.argv[1:] if argv is None else argv)
    if arg_list and arg_list[0] == 'distill-labels':
        import score_decision_teacher
        return score_decision_teacher.main(arg_list[1:])

    args = parse_args(arg_list)
    import exp0_sft
    from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner

    rng = random.Random(args.seed)
    torch.manual_seed(args.seed)

    all_rows = _load_decision_rows(args.train_jsonl)
    if args.cal_jsonl:
        train_rows = all_rows
        cal_rows = _load_decision_rows(args.cal_jsonl)
        cal_split_info = {
            'mode': 'explicit_cal_jsonl',
            'train_rows': len(train_rows),
            'cal_rows': len(cal_rows),
        }
    else:
        train_rows, cal_rows, cal_split_info = split_train_cal_rows(
            all_rows,
            float(args.cal_fraction),
            rng,
            row_level=bool(getattr(args, 'row_level_cal_split', False)),
        )
    print(json.dumps({'event': 'decision_head_cal_split', **cal_split_info}), flush=True)

    from safetensors.torch import save_file
    from transformers import AutoTokenizer

    model, state, _special = exp0_sft.load_model(args.checkpoint, args.base, dtype=torch.bfloat16)
    tokenizer = AutoTokenizer.from_pretrained(args.base, trust_remote_code=True)
    alphabet = build_label_alphabet(tokenizer, max_options=args.max_options)
    max_k = max(len(r['options']) for r in train_rows + cal_rows)
    if len(alphabet) < max_k:
        raise ValueError(f'tokenizer yielded only {len(alphabet)} single-token labels, need {max_k}')

    spec = AdapterSpec.for_rl(
        rank=args.lora_rank,
        alpha=args.lora_alpha,
        trainable_rows=False,
    )
    learner = Lfm3Learner.from_model(
        model,
        spec,
        state=state,
        base_checkpoint_path=str(args.checkpoint),
        tokenizer=tokenizer,
        seed=args.seed,
    )

    svd_init_report: dict[str, Any] | None = None
    if args.init_lora_from_diff:
        base_dir, d1_dir = args.init_lora_from_diff
        base_sd = load_state_dict_from_dir(base_dir)
        d1_sd = load_state_dict_from_dir(d1_dir)
        svd_init_report = apply_svd_lora_init(learner, base_sd, d1_sd)
        del base_sd, d1_sd
        print(json.dumps({
            'event': 'decision_head_svd_init',
            'base_dir': str(base_dir),
            'd1_dir': str(d1_dir),
            'matched': svd_init_report['matched'],
            'applied_to_learner': svd_init_report['applied_to_learner'],
            'mean_fro_ratio': svd_init_report['mean_fro_ratio'],
            'global_fro_ratio': svd_init_report['global_fro_ratio'],
            'global_energy_ratio': svd_init_report['global_energy_ratio'],
            'shape_mismatches': len(svd_init_report['shape_mismatches']),
        }), flush=True)

    from natlang_neuralese.train import lfm3_fast
    optimizer = learner.build_optimizer(lr=args.lr, weight_decay=float(args.weight_decay))
    forward = lfm3_fast.hidden if getattr(model, '_lfm3_fast', None) is not None else exp0_sft.hidden

    steps_per_epoch = max(1, math.ceil(len(train_rows) / max(1, args.batch_size)))
    total_steps = steps_per_epoch * max(1, args.epochs)
    if args.max_steps:
        total_steps = min(total_steps, int(args.max_steps))
    warmup_steps = max(1, int(round(total_steps * float(args.warmup_ratio)))) if args.warmup_ratio > 0 else 0

    def _lr_for_step(step_idx: int) -> float:
        peak = float(args.lr)
        if args.lr_schedule == 'constant' or total_steps <= 1:
            return peak
        if warmup_steps > 0 and step_idx < warmup_steps:
            return peak * float(step_idx + 1) / float(warmup_steps)
        progress = float(step_idx - warmup_steps) / float(max(1, total_steps - warmup_steps))
        progress = min(1.0, max(0.0, progress))
        floor = float(args.min_lr_ratio)
        return peak * (floor + (1.0 - floor) * 0.5 * (1.0 + math.cos(math.pi * progress)))

    step = 0
    model.train()
    for epoch in range(args.epochs):
        order = list(range(len(train_rows)))
        rng.shuffle(order)
        for start in range(0, len(order), args.batch_size):
            batch_rows = [train_rows[i] for i in order[start:start + args.batch_size]]
            chains = build_paired_order_chains(
                batch_rows,
                tokenizer,
                alphabet,
                rng=rng,
                permute=args.permute_options,
                paired_reverse_order=bool(getattr(args, 'paired_reverse_order', True)),
                teacher_distill_alpha=args.teacher_distill_alpha,
                include_teacher_hidden=(args.hidden_distill_weight > 0.0),
                utility_temperature=args.utility_temperature,
                hard_labels_only=args.hard_labels_only,
            )
            soft_utility_rows = sum(1 for c in chains if c['decision'].get('soft_utility_target'))
            cur_lr = _lr_for_step(step)
            for pg in optimizer.param_groups:
                pg['lr'] = cur_lr
            optimizer.zero_grad(set_to_none=True)
            total, _computed, report = exp0_sft.decision_backward(
                model, forward, chains, float(len(chains)),
                args.pack_tokens, args.activation_gb,
                fast=getattr(model, '_lfm3_fast', None) is not None,
                margin_weight=args.margin_weight,
                margin_target=args.margin_target,
                brier_weight=args.brier_weight,
                hidden_distill_weight=args.hidden_distill_weight,
                single_pass=True,
                soft_margin_mode=args.soft_margin_mode,
            )
            torch.nn.utils.clip_grad_norm_(learner.trainable_parameters(), 1.0)
            optimizer.step()
            step += 1
            step_log: dict[str, Any] = {
                'event': 'decision_head_step',
                'epoch': epoch,
                'step': step,
                'lr': cur_lr,
                'loss': total / max(1, len(chains)),
                'ce': report['ce'] / max(1, report['decisions']),
                'margin': report['margin'] / max(1, report['decisions']),
                'brier': report['brier'] / max(1, report['decisions']),
                'acc': report['correct'] / max(1, report['decisions']),
            }
            if soft_utility_rows > 0:
                step_log['soft_utility_rows'] = soft_utility_rows
            if report.get('hidden_count', 0) > 0:
                step_log['hidden_loss'] = report['hidden_loss'] / report['hidden_count']
                step_log['hidden_count'] = report['hidden_count']
            print(json.dumps(step_log), flush=True)
            if args.max_steps and step >= args.max_steps:
                break
        if args.max_steps and step >= args.max_steps:
            break

    model.eval()
    cal_logits, cal_targets = _evaluate_calibration_logits(
        model, forward, cal_rows, tokenizer, alphabet, order_symmetric=bool(args.order_symmetric)
    )
    temperatures, temp_report = fit_bucketed_temperatures_report(cal_logits, cal_targets)
    cal_probs = [
        F.softmax(logits / temperatures[option_bucket(logits.numel())], dim=0)
        for logits in cal_logits
    ]
    conformal = fit_conformal_margin_threshold(cal_probs, cal_targets, alpha=args.alpha)
    cal_acc = (
        sum(int(int(torch.argmax(p).item()) == int(y)) for p, y in zip(cal_probs, cal_targets)) / len(cal_targets)
        if cal_targets else 0.0
    )
    cal_ece = compute_ece(cal_probs, cal_targets)
    cal_regret = compute_utility_regret_metrics(cal_rows, cal_probs, is_probs=True)

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    factors, scales = learner.factor_tensors()
    save_file({k: v.detach().cpu().contiguous() for k, v in factors.items()}, str(out_dir / 'decision_lora.safetensors'))
    (out_dir / 'decision_lora_meta.json').write_text(
        json.dumps({'spec': spec.to_dict(), 'scales': scales, 'step': step, 'adapter_name': args.adapter_name}, indent=2) + '\n',
        encoding='utf-8',
    )
    torch.save(
        {
            'step': step,
            'spec': spec.to_dict(),
            'trainable': {k: v.detach().cpu() for k, v in learner.named_trainable_tensors().items()},
        },
        out_dir / 'learner_state.pt',
    )
    cal_metrics: dict[str, Any] = {
        'temperatures': temp_report,
        'conformal': conformal,
        'cal_acc': float(cal_acc),
        'cal_ece': float(cal_ece),
        'steps': step,
        'lora_rank': args.lora_rank,
        'soft_margin_mode': str(args.soft_margin_mode),
        'teacher_distill_alpha': float(args.teacher_distill_alpha),
        'utility_temperature': float(args.utility_temperature),
        'hard_labels_only': bool(args.hard_labels_only),
        'hidden_distill_weight': float(args.hidden_distill_weight),
    }
    if cal_regret is not None:
        cal_metrics['utility_regret'] = cal_regret
        cal_metrics['mean_utility_regret'] = float(cal_regret['mean_utility_regret'])
        cal_metrics['regret_rate'] = float(cal_regret['regret_rate'])
    if svd_init_report is not None:
        cal_metrics['svd_init'] = {
            'matched': svd_init_report['matched'],
            'applied_to_learner': svd_init_report['applied_to_learner'],
            'mean_fro_ratio': svd_init_report['mean_fro_ratio'],
            'global_fro_ratio': svd_init_report['global_fro_ratio'],
            'global_energy_ratio': svd_init_report['global_energy_ratio'],
        }
    if args.export_peft or args.export_gguf:
        export_report = export_decision_lora_formats(
            out_dir,
            args.base,
            export_peft=bool(args.export_peft),
            export_gguf=bool(args.export_gguf),
            gguf_outtype=str(args.gguf_outtype),
        )
        cal_metrics['exports'] = export_report
    config = export_decision_head_config(
        out_dir / 'decision_head.json',
        temperatures_by_options=temperatures,
        margin_threshold=float(conformal['threshold']),
        fast_threshold=args.fast_threshold,
        adapter=args.adapter_name,
        labels=[code for code, _ in alphabet],
        calibration_metrics=cal_metrics,
        mode='label',
        order_symmetric=args.order_symmetric,
    )
    print(json.dumps({'event': 'decision_head_done', 'out_dir': str(out_dir), 'config': config}), flush=True)
    return config


if __name__ == '__main__':
    main()
