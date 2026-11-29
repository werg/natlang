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
from typing import Any, Sequence

import numpy as np
import torch
import torch.nn.functional as F

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts' / 'neuralese_data')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

OPTION_BUCKETS: tuple[str, ...] = ('2', '3_5', '6_10', '11')
DECISION_PROMPT_PREFIX = 'Answer this call now, without tools.'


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
    order_symmetric: bool = False,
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
            if 'label' not in row and 'probabilities' not in row:
                raise ValueError('each decision JSONL row must have "label" or "probabilities"')
            rows.append(row)
    return rows


def _row_to_label_chain(
    row: dict[str, Any],
    tokenizer: Any,
    alphabet: Sequence[tuple[str, int]],
    *,
    rng: random.Random | None = None,
    permute: bool = True,
) -> dict[str, Any]:
    """Convert one verified decision row into a single-token label chain for `exp0_sft.decision_backward`."""
    options = list(row['options'])
    k = len(options)
    perm = list(range(k))
    if permute and rng is not None:
        rng.shuffle(perm)
    messages, _used_codes, perm = render_label_decision_prompt(row['messages'], options, alphabet, perm=perm)
    prompt_text = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )
    prompt_ids = _encode_single_text(tokenizer, prompt_text)
    if 'probabilities' in row:
        raw_probs = [float(p) for p in row['probabilities']]
        permuted_probs = [raw_probs[orig_idx] for orig_idx in perm]
        target_idx = max(range(k), key=permuted_probs.__getitem__)
        decision_meta: dict[str, Any] = {
            'options': [[int(alphabet[i][1])] for i in range(k)],
            'probabilities': permuted_probs,
            'label': target_idx,
        }
    else:
        orig_label = int(row['label'])
        target_idx = perm.index(orig_label)
        decision_meta = {
            'options': [[int(alphabet[i][1])] for i in range(k)],
            'label': target_idx,
        }
    chosen_token = int(alphabet[target_idx][1])
    full_ids = np.asarray(prompt_ids + [chosen_token], dtype=np.int64)
    return {
        'ids': full_ids,
        'segs': [(len(prompt_ids), 1, {'id': row.get('id', 'decision'), 'sample': np.asarray([chosen_token], np.int64)})],
        'decision': decision_meta,
        'decision_objective': True,
        'decision_reasoning': 0,
    }


def _evaluate_calibration_logits(
    model: Any,
    forward: Any,
    rows: Sequence[dict[str, Any]],
    tokenizer: Any,
    alphabet: Sequence[tuple[str, int]],
) -> tuple[list[torch.Tensor], list[int]]:
    """Single-pass forward scoring over calibration rows (no option permutation)."""
    device = model.lm_head.weight.device
    logits_list: list[torch.Tensor] = []
    targets_list: list[int] = []
    with torch.no_grad():
        for row in rows:
            chain = _row_to_label_chain(row, tokenizer, alphabet, permute=False)
            prompt_len = chain['segs'][0][0]
            prompt_ids = torch.from_numpy(chain['ids'][:prompt_len]).to(device)
            h = forward(model, prompt_ids)
            last_h = h[prompt_len - 1:prompt_len]
            row_logits = (last_h.float() @ model.lm_head.weight.float().T)[0]
            opt_ids = torch.tensor([ids[0] for ids in chain['decision']['options']], dtype=torch.long, device=device)
            logits_list.append(row_logits[opt_ids].cpu())
            targets_list.append(int(chain['decision']['label']))
    return logits_list, targets_list


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description='Train a switchable Granite-Switch Decision Head LoRA and conformal calibrator.')
    p.add_argument('--checkpoint', required=True, help='Starting LFM3 checkpoint directory or file')
    p.add_argument('--base', required=True, help='Base HF model directory (config + tokenizer)')
    p.add_argument('--train-jsonl', required=True, help='Verified decision rows JSONL')
    p.add_argument('--cal-jsonl', default=None, help='Held-out calibration JSONL (optional; else split from train)')
    p.add_argument('--cal-fraction', type=float, default=0.15, help='Calibration holdout fraction when --cal-jsonl omitted')
    p.add_argument('--out-dir', required=True, help='Output directory for LoRA weights and decision_head.json')
    p.add_argument('--lora-rank', type=int, default=16, help='Decision Head LoRA rank (default 16)')
    p.add_argument('--lora-alpha', type=float, default=None, help='Decision Head LoRA alpha (default = rank)')
    p.add_argument('--lr', type=float, default=1e-4, help='Peak learning rate (default 1e-4)')
    p.add_argument('--epochs', type=int, default=2, help='Training epochs (default 2)')
    p.add_argument('--max-steps', type=int, default=0, help='Optional max optimizer steps (0 = full epochs)')
    p.add_argument('--batch-size', type=int, default=8, help='Decisions per optimizer step (default 8)')
    p.add_argument('--pack-tokens', type=int, default=16384, help='Packed tokens budget per forward')
    p.add_argument('--activation-gb', type=float, default=20.0, help='Activation checkpointing budget in GiB')
    p.add_argument('--margin-weight', type=float, default=0.25, help='Hinge logit-margin loss weight (default 0.25; 0 opts out)')
    p.add_argument('--margin-target', type=float, default=2.0, help='Hinge logit-margin target in nats (default 2.0)')
    p.add_argument('--brier-weight', type=float, default=0.10, help='Brier calibration loss weight (default 0.10; 0 opts out)')
    p.add_argument('--permute-options', action=argparse.BooleanOptionalAction, default=True,
                   help='Randomly permute option order on every training example (default: True)')
    p.add_argument('--alpha', type=float, default=0.02, help='Split-conformal fast-path error bound (default 0.02)')
    p.add_argument('--fast-threshold', type=float, default=0.85, help='Minimum calibrated top-1 probability (default 0.85)')
    p.add_argument('--order-symmetric', action='store_true', help='Enable orderSymmetric in exported decision_head.json')
    p.add_argument('--adapter-name', default='decision-head', help='Logical adapter cell ID recorded in decision_head.json')
    p.add_argument('--max-options', type=int, default=255, help='Maximum single-token labels to extract (default 255)')
    p.add_argument('--seed', type=int, default=42)
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    args = parse_args(argv)
    import exp0_sft
    from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner

    rng = random.Random(args.seed)
    torch.manual_seed(args.seed)

    all_rows = _load_decision_rows(args.train_jsonl)
    if args.cal_jsonl:
        train_rows = all_rows
        cal_rows = _load_decision_rows(args.cal_jsonl)
    else:
        shuffled = list(all_rows)
        rng.shuffle(shuffled)
        n_cal = max(1, int(round(len(shuffled) * float(args.cal_fraction))))
        cal_rows = shuffled[:n_cal]
        train_rows = shuffled[n_cal:]
        if not train_rows:
            raise ValueError('not enough rows after calibration split')

    model, tokenizer, _ = exp0_sft.load_model(args.checkpoint, args.base, dtype=torch.bfloat16)
    alphabet = build_label_alphabet(tokenizer, max_options=args.max_options)
    max_k = max(len(r['options']) for r in train_rows + cal_rows)
    if len(alphabet) < max_k:
        raise ValueError(f'tokenizer yielded only {len(alphabet)} single-token labels, need {max_k}')

    spec = AdapterSpec.for_rl(
        rank=args.lora_rank,
        alpha=args.lora_alpha,
        trainable_rows=False,
    )
    learner = Lfm3Learner.from_model(model, spec, tokenizer=tokenizer, seed=args.seed)
    optimizer = learner.build_optimizer(lr=args.lr)
    forward = exp0_sft.fast_hidden if getattr(model, '_lfm3_fast', None) is not None else exp0_sft.hidden

    step = 0
    model.train()
    for epoch in range(args.epochs):
        order = list(range(len(train_rows)))
        rng.shuffle(order)
        for start in range(0, len(order), args.batch_size):
            batch_rows = [train_rows[i] for i in order[start:start + args.batch_size]]
            chains = [
                _row_to_label_chain(row, tokenizer, alphabet, rng=rng, permute=args.permute_options)
                for row in batch_rows
            ]
            optimizer.zero_grad(set_to_none=True)
            total, _computed, report = exp0_sft.decision_backward(
                model, forward, chains, float(len(chains)),
                args.pack_tokens, args.activation_gb,
                fast=getattr(model, '_lfm3_fast', None) is not None,
                margin_weight=args.margin_weight,
                margin_target=args.margin_target,
                brier_weight=args.brier_weight,
                single_pass=True,
            )
            torch.nn.utils.clip_grad_norm_(learner.trainable_parameters(), 1.0)
            optimizer.step()
            step += 1
            print(json.dumps({
                'event': 'decision_head_step',
                'epoch': epoch,
                'step': step,
                'loss': total / max(1, len(chains)),
                'ce': report['ce'] / max(1, report['decisions']),
                'margin': report['margin'] / max(1, report['decisions']),
                'brier': report['brier'] / max(1, report['decisions']),
                'acc': report['correct'] / max(1, report['decisions']),
            }), flush=True)
            if args.max_steps and step >= args.max_steps:
                break
        if args.max_steps and step >= args.max_steps:
            break

    model.eval()
    cal_logits, cal_targets = _evaluate_calibration_logits(model, forward, cal_rows, tokenizer, alphabet)
    temperatures, temp_report = fit_bucketed_temperatures_report(cal_logits, cal_targets)
    cal_probs = [
        F.softmax(logits / temperatures[option_bucket(logits.numel())], dim=0)
        for logits in cal_logits
    ]
    conformal = fit_conformal_margin_threshold(cal_probs, cal_targets, alpha=args.alpha)

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    learner.save_state(out_dir / 'learner_state', optimizer=optimizer, step=step)
    config = export_decision_head_config(
        out_dir / 'decision_head.json',
        temperatures_by_options=temperatures,
        margin_threshold=float(conformal['threshold']),
        fast_threshold=args.fast_threshold,
        adapter=args.adapter_name,
        labels=[code for code, _ in alphabet],
        calibration_metrics={
            'temperatures': temp_report,
            'conformal': conformal,
            'steps': step,
            'lora_rank': args.lora_rank,
        },
        mode='label',
        order_symmetric=args.order_symmetric,
    )
    print(json.dumps({'event': 'decision_head_done', 'out_dir': str(out_dir), 'config': config}), flush=True)
    return config


if __name__ == '__main__':
    main()
