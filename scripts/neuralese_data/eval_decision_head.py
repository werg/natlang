#!/usr/bin/env python3
"""Head-to-head GPU evaluator for the Switchable System-1 Decision Head.

Compares:
  1. Base LFM3 checkpoint (zero LoRA)
  2. Base + Switchable Decision LoRA (single-pass)
  3. Base + Switchable Decision LoRA (order-symmetric 2-pass)
  4. Optional LiquidAI/d1-2B bidirectional SystemOne teacher

Reports accuracy, raw & temperature-calibrated NLL, Brier score, logit margins,
and out-of-sample split-conformal fast-path coverage & empirical risk overall
and broken down by dataset family.
"""
from __future__ import annotations

import argparse
import gc
import json
import math
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Sequence

import numpy as np
import torch
import torch.nn.functional as F

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts' / 'neuralese_data')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import train_decision_head as tdh  # noqa: E402
from natlang_neuralese.rl.cognitive_contrasts import (  # noqa: E402
    evaluate_decision_order_and_contrasts,
    validate_decision_scores,
)


def _load_jsonl(path: str | Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def _source_group(row: dict[str, Any]) -> str:
    src = str(row.get('source') or 'unknown')
    parts = src.split(':')
    if parts[0] == 'open-jev' and len(parts) >= 2:
        return f'open-jev:{parts[1]}'
    if parts[0] == 'external-eval' and len(parts) >= 3:
        return f'localllama:{parts[2]}'
    return parts[0]


def _encode_rows(
    rows: Sequence[dict[str, Any]],
    tokenizer: Any,
    alphabet: Sequence[tuple[str, int]],
    *,
    reverse_options: bool = False,
) -> list[tuple[np.ndarray, list[int], int]]:
    """Return list of (prompt_ids, option_token_ids_in_canonical_order, canonical_label)."""
    encoded: list[tuple[np.ndarray, list[int], int]] = []
    for row in rows:
        k = len(row['options'])
        perm = list(reversed(range(k))) if reverse_options else list(range(k))
        messages, _used_codes, perm = tdh.render_label_decision_prompt(
            row['messages'], row['options'], alphabet, perm=perm
        )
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
        prompt_ids = np.asarray(tdh._encode_single_text(tokenizer, prompt_text), dtype=np.int64)
        # Map canonical option index c -> displayed label token id
        canon_opt_toks = [0] * k
        for disp_idx, canon_idx in enumerate(perm):
            canon_opt_toks[canon_idx] = int(alphabet[disp_idx][1])
        if row.get('label') is not None:
            label = int(row['label'])
        elif row.get('probabilities') is not None:
            probs = [float(p) for p in row['probabilities']]
            label = max(range(k), key=probs.__getitem__)
        else:
            soft_u, _ = tdh.compute_soft_utility_target(row, temperature=1.0, hard_labels_only=False)
            if soft_u is not None:
                label = max(range(k), key=soft_u.__getitem__)
            else:
                raise ValueError(f'row {row.get("id")!r} has no label')
        encoded.append((prompt_ids, canon_opt_toks, label))
    return encoded


def _score_lfm3_packed(
    model: Any,
    forward: Any,
    encoded: Sequence[tuple[np.ndarray, list[int], int]],
    *,
    pack_tokens: int = 24576,
    max_seq_tokens: int = 12288,
) -> list[torch.Tensor]:
    """Single-pass packed forward scoring returning canonical-order logits per row."""
    device = model.lm_head.weight.device
    is_fast = getattr(model, '_lfm3_fast', None) is not None
    lm_w = model.lm_head.weight.float()
    logits_out: list[torch.Tensor | None] = [None] * len(encoded)

    # Sort by length for tight packing while restoring original indices
    order = sorted(range(len(encoded)), key=lambda i: len(encoded[i][0]))
    batch: list[tuple[int, np.ndarray, list[int]]] = []
    batch_tokens = 0

    def _flush(items: list[tuple[int, np.ndarray, list[int]]]) -> None:
        if not items:
            return
        if is_fast:
            seqlens = [len(ids) for _, ids, _ in items]
            packed = torch.from_numpy(np.concatenate([ids for _, ids, _ in items])).to(device)
            h = forward(model, packed, seqlens)
            ends = np.cumsum(seqlens) - 1
            last_h = h[torch.as_tensor(ends, dtype=torch.long, device=device)].float()
            full_logits = last_h @ lm_w.T
            for row_pos, (orig_idx, _ids, opt_toks) in enumerate(items):
                opt_t = torch.tensor(opt_toks, dtype=torch.long, device=device)
                logits_out[orig_idx] = full_logits[row_pos, opt_t].cpu()
        else:
            for orig_idx, ids, opt_toks in items:
                p_ids = torch.from_numpy(ids).to(device)
                h = forward(model, p_ids)
                last_h = h[-1:].float()
                row_logits = (last_h @ lm_w.T)[0]
                opt_t = torch.tensor(opt_toks, dtype=torch.long, device=device)
                logits_out[orig_idx] = row_logits[opt_t].cpu()

    with torch.no_grad():
        for idx in order:
            ids, opt_toks, _label = encoded[idx]
            if len(ids) > max_seq_tokens:
                ids = ids[-max_seq_tokens:]
            if batch and batch_tokens + len(ids) > pack_tokens:
                _flush(batch)
                batch = []
                batch_tokens = 0
            batch.append((idx, ids, opt_toks))
            batch_tokens += len(ids)
        _flush(batch)

    return [t for t in logits_out if t is not None]


def _compute_metrics(
    rows: Sequence[dict[str, Any]],
    logits_or_probs: Sequence[torch.Tensor],
    targets: Sequence[int],
    *,
    is_probs: bool = False,
    temperatures_by_options: dict[str, float] | None = None,
    margin_threshold: float | None = None,
    fast_threshold: float = 0.85,
) -> dict[str, Any]:
    def _agg(indices: Sequence[int]) -> dict[str, Any]:
        n = len(indices)
        if n == 0:
            return {'n': 0}
        correct = 0
        nll_raw = 0.0
        nll_cal = 0.0
        brier_raw = 0.0
        brier_cal = 0.0
        signed_margin_sum = 0.0
        top12_margin_sum = 0.0
        conf_settled = 0
        conf_wrong = 0
        both_settled = 0
        both_wrong = 0
        cal_probs_list: list[torch.Tensor] = []
        y_list: list[int] = []

        for i in indices:
            vec = logits_or_probs[i].float()
            validate_decision_scores(
                vec.detach().cpu().tolist(),
                expected_k=len(rows[i].get('options') or ()) or None,
                row_id=str(rows[i].get('id') or f'row-{i}'),
            )
            y = int(targets[i])
            k = vec.numel()
            if is_probs:
                p_raw = vec.clamp_min(1e-7)
                p_raw = p_raw / p_raw.sum()
                p_cal = p_raw
                log_p_raw = p_raw.log()
                log_p_cal = log_p_raw
            else:
                log_p_raw = F.log_softmax(vec, dim=0)
                p_raw = log_p_raw.exp()
                temp = 1.0
                if temperatures_by_options is not None:
                    temp = float(temperatures_by_options.get(tdh.option_bucket(k), 1.0))
                log_p_cal = F.log_softmax(vec / temp, dim=0)
                p_cal = log_p_cal.exp()

            cal_probs_list.append(p_cal)
            y_list.append(y)
            pred = int(torch.argmax(p_cal).item())
            is_right = (pred == y)
            if is_right:
                correct += 1
            nll_raw += float(-log_p_raw[y].item())
            nll_cal += float(-log_p_cal[y].item())

            one_hot = torch.zeros_like(p_raw)
            one_hot[y] = 1.0
            brier_raw += float(((p_raw - one_hot) ** 2).sum().item())
            brier_cal += float(((p_cal - one_hot) ** 2).sum().item())

            # Margins
            if not is_probs:
                other = torch.cat([vec[:y], vec[y + 1:]])
                signed_margin_sum += float((vec[y] - other.max()).item())
                top2 = torch.topk(vec, k=2).values
                top12_margin_sum += float((top2[0] - top2[1]).item())
            else:
                top2_lp = torch.topk(log_p_cal, k=2).values
                top12_margin_sum += float((top2_lp[0] - top2_lp[1]).item())
                other_lp = torch.cat([log_p_cal[:y], log_p_cal[y + 1:]])
                signed_margin_sum += float((log_p_cal[y] - other_lp.max()).item())

            top2_p = torch.topk(p_cal, k=2).values
            p_top1 = float(top2_p[0].item())
            p_margin = float((top2_p[0] - top2_p[1]).item())

            if margin_threshold is not None:
                if p_margin >= margin_threshold:
                    conf_settled += 1
                    if not is_right:
                        conf_wrong += 1
                if p_margin >= margin_threshold and p_top1 >= fast_threshold:
                    both_settled += 1
                    if not is_right:
                        both_wrong += 1

        ece_cal = tdh.compute_ece(cal_probs_list, y_list)
        regret_stats = tdh.compute_utility_regret_metrics(
            [rows[i] for i in indices], cal_probs_list, is_probs=True
        )
        res: dict[str, Any] = {
            'n': n,
            'acc': round(correct / n, 5),
            'ece_cal': round(ece_cal, 5),
            'nll_raw': round(nll_raw / n, 5),
            'nll_cal': round(nll_cal / n, 5),
            'brier_raw': round(brier_raw / n, 5),
            'brier_cal': round(brier_cal / n, 5),
            'mean_signed_margin': round(signed_margin_sum / n, 4),
            'mean_top12_margin': round(top12_margin_sum / n, 4),
        }
        if regret_stats is not None:
            res['mean_utility_regret'] = round(regret_stats['mean_utility_regret'], 6)
            res['regret_rate'] = round(regret_stats['regret_rate'], 5)
            res['n_utility_rows'] = regret_stats['n_utility_rows']
        if margin_threshold is not None:
            res['conformal_only'] = {
                'threshold': round(margin_threshold, 5),
                'coverage': round(conf_settled / n, 5),
                'settled_acc': round((conf_settled - conf_wrong) / conf_settled, 5) if conf_settled else None,
                'empirical_risk': round(conf_wrong / n, 5),
                'n_settled': conf_settled,
                'n_settled_wrong': conf_wrong,
            }
            res['conformal_and_fast'] = {
                'threshold': round(margin_threshold, 5),
                'fast_threshold': round(fast_threshold, 5),
                'coverage': round(both_settled / n, 5),
                'settled_acc': round((both_settled - both_wrong) / both_settled, 5) if both_settled else None,
                'empirical_risk': round(both_wrong / n, 5),
                'n_settled': both_settled,
                'n_settled_wrong': both_wrong,
            }
        return res

    all_idx = list(range(len(rows)))
    by_group: dict[str, list[int]] = defaultdict(list)
    by_bucket: dict[str, list[int]] = defaultdict(list)
    non_vizdoom: list[int] = []
    for i, r in enumerate(rows):
        g = _source_group(r)
        by_group[g].append(i)
        by_bucket[tdh.option_bucket(len(r['options']))].append(i)
        if g != 'open-jev:vizdoom-basic-v1':
            non_vizdoom.append(i)

    out = {
        'overall': _agg(all_idx),
        'by_group': {g: _agg(idxs) for g, idxs in sorted(by_group.items())},
        'by_bucket': {b: _agg(idxs) for b, idxs in sorted(by_bucket.items())},
    }
    if len(non_vizdoom) < len(all_idx):
        out['overall_no_vizdoom'] = _agg(non_vizdoom)
    return out


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description='Head-to-head GPU evaluation of Base vs Decision LoRA vs d1-2B')
    p.add_argument('--checkpoint', required=True, help='Base LFM3 checkpoint path')
    p.add_argument('--base', required=True, help='Base HF model directory')
    p.add_argument('--run-dir', required=True, help='Trained decision head run dir (learner_state.pt + decision_head.json)')
    p.add_argument('--eval-jsonl', action='append', required=True, help='NAME=PATH evaluation JSONL split (repeatable)')
    p.add_argument('--d1-dir', default=None, help='Optional local LiquidAI/d1-2B directory')
    p.add_argument('--d1-batch-size', type=int, default=16)
    p.add_argument('--skip-base', action='store_true', help='Skip base_v12 evaluation (reuse prior baseline)')
    p.add_argument('--pack-tokens', type=int, default=24576)
    p.add_argument('--out-json', required=True, help='Output JSON path for full evaluation report')
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    args = parse_args(argv)
    import exp0_sft
    from natlang_neuralese.train import lfm3_fast
    from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner
    from transformers import AutoTokenizer

    run_dir = Path(args.run_dir)
    head_cfg = json.loads((run_dir / 'decision_head.json').read_text(encoding='utf-8'))
    temps = head_cfg.get('temperaturesByOptions') or {}
    margin_tau = float(head_cfg['marginThreshold'])
    fast_tau = float(head_cfg.get('fastThreshold', 0.85))

    splits: dict[str, list[dict[str, Any]]] = {}
    for spec_str in args.eval_jsonl:
        if '=' not in spec_str:
            raise ValueError(f'--eval-jsonl must be NAME=PATH, got {spec_str!r}')
        name, path = spec_str.split('=', 1)
        splits[name] = _load_jsonl(path)
        print(json.dumps({'event': 'eval_loaded_split', 'name': name, 'rows': len(splits[name])}), flush=True)

    tokenizer = AutoTokenizer.from_pretrained(args.base, trust_remote_code=True)
    max_k = max(len(r['options']) for rows in splits.values() for r in rows)
    alphabet = tdh.build_label_alphabet(tokenizer, max_options=max(255, max_k))

    encoded_fwd = {name: _encode_rows(rows, tokenizer, alphabet, reverse_options=False) for name, rows in splits.items()}
    encoded_rev = {name: _encode_rows(rows, tokenizer, alphabet, reverse_options=True) for name, rows in splits.items()}
    targets = {name: [t for _, _, t in enc] for name, enc in encoded_fwd.items()}

    report: dict[str, Any] = {
        'checkpoint': str(args.checkpoint),
        'run_dir': str(run_dir),
        'decision_head_config': {
            'adapter': head_cfg.get('adapter'),
            'temperaturesByOptions': temps,
            'marginThreshold': margin_tau,
            'fastThreshold': fast_tau,
        },
        'splits': {name: {} for name in splits},
    }

    # 1. Load base model + zero-initialized Lfm3Learner so lfm3_fast packed kernels run for both Base & LoRA
    t0 = time.time()
    model, state, _special = exp0_sft.load_model(args.checkpoint, args.base, dtype=torch.bfloat16)
    learner_ckpt = torch.load(run_dir / 'learner_state.pt', map_location='cpu', weights_only=False)
    spec = AdapterSpec.from_dict(learner_ckpt['spec'])
    learner = Lfm3Learner.from_model(
        model,
        spec,
        state=state,
        base_checkpoint_path=str(args.checkpoint),
        tokenizer=tokenizer,
    )
    # Explicitly zero lora_B for exact Base v12 (zero-delta) evaluation using fast packed kernels
    dst_map = learner.named_trainable_tensors()
    with torch.no_grad():
        for k_name, dst in dst_map.items():
            if k_name.startswith('lora_B.'):
                dst.zero_()
    model.eval()
    forward = lfm3_fast.hidden if getattr(model, '_lfm3_fast', None) is not None else exp0_sft.hidden
    print(json.dumps({
        'event': 'eval_base_loaded',
        'sec': round(time.time() - t0, 2),
        'lfm3_fast': getattr(model, '_lfm3_fast', None) is not None,
    }), flush=True)

    if not args.skip_base:
        for name, rows in splits.items():
            ts = time.time()
            base_logits = _score_lfm3_packed(model, forward, encoded_fwd[name], pack_tokens=args.pack_tokens)
            # Quick parity check on first 3 rows vs unbatched
            unbatched_logits = _score_lfm3_packed(model, forward, encoded_fwd[name][:3], pack_tokens=1)
            max_pack_diff = max(float((base_logits[i] - unbatched_logits[i]).abs().max().item()) for i in range(min(3, len(rows))))
            metrics = _compute_metrics(rows, base_logits, targets[name], temperatures_by_options=None, margin_threshold=None)
            metrics['sec'] = round(time.time() - ts, 2)
            metrics['max_pack_diff'] = round(max_pack_diff, 6)
            report['splits'][name]['base_v12'] = metrics
            print(json.dumps({'event': 'eval_done', 'model': 'base_v12', 'split': name, 'overall': metrics['overall'], 'sec': metrics['sec'], 'max_pack_diff': metrics['max_pack_diff']}), flush=True)

    # 2. Load trained Decision LoRA weights and evaluate 1-pass + order-symmetric 2-pass
    src_map = learner_ckpt['trainable']
    assert set(dst_map.keys()) == set(src_map.keys()), f'trainable key mismatch: {len(dst_map)} vs {len(src_map)}'
    with torch.no_grad():
        for k_name, dst in dst_map.items():
            dst.copy_(src_map[k_name].to(device=dst.device, dtype=dst.dtype))
    model.eval()
    print(json.dumps({'event': 'eval_lora_attached', 'tensors': len(dst_map), 'step': learner_ckpt.get('step')}), flush=True)

    for name, rows in splits.items():
        ts = time.time()
        fwd_logits = _score_lfm3_packed(model, forward, encoded_fwd[name], pack_tokens=args.pack_tokens)
        m_1pass = _compute_metrics(
            rows, fwd_logits, targets[name],
            temperatures_by_options=temps,
            margin_threshold=margin_tau,
            fast_threshold=fast_tau,
        )
        m_1pass['sec'] = round(time.time() - ts, 2)
        report['splits'][name]['decision_lora_1pass'] = m_1pass
        print(json.dumps({'event': 'eval_done', 'model': 'decision_lora_1pass', 'split': name, 'overall': m_1pass['overall'], 'sec': m_1pass['sec']}), flush=True)

        ts_rev = time.time()
        rev_logits = _score_lfm3_packed(model, forward, encoded_rev[name], pack_tokens=args.pack_tokens)
        sym_logits = [0.5 * (a + b) for a, b in zip(fwd_logits, rev_logits)]
        m_sym = _compute_metrics(
            rows, sym_logits, targets[name],
            temperatures_by_options=temps,
            margin_threshold=margin_tau,
            fast_threshold=fast_tau,
        )
        m_sym['order_and_contrasts'] = evaluate_decision_order_and_contrasts(
            rows,
            [t.detach().cpu().tolist() for t in fwd_logits],
            targets[name],
            rev_scores=[t.detach().cpu().tolist() for t in rev_logits],
        )
        m_sym['sec'] = round(time.time() - ts_rev, 2)
        report['splits'][name]['decision_lora_sym'] = m_sym
        print(json.dumps({'event': 'eval_done', 'model': 'decision_lora_sym', 'split': name, 'overall': m_sym['overall'], 'sec': m_sym['sec']}), flush=True)

    out_path = Path(args.out_json)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')

    # Free LFM3 before loading d1-2B
    del learner, model, state, learner_ckpt
    gc.collect()
    torch.cuda.empty_cache()

    # 3. Optional LiquidAI/d1-2B teacher evaluation
    if args.d1_dir:
        import score_decision_teacher as sdt
        t_d1 = time.time()
        d1_engine = sdt._load_d1_system_one_engine(
            args.d1_dir,
            base_model=args.base,
            device='cuda',
            dtype=torch.bfloat16,
        )
        if d1_engine is None:
            raise RuntimeError(f'Failed to load LiquidAI/d1-2B from {args.d1_dir}')
        print(json.dumps({'event': 'eval_d1_loaded', 'sec': round(time.time() - t_d1, 2)}), flush=True)
        for name, rows in splits.items():
            ts = time.time()
            scored = sdt.score_rows_with_d1_system_one(
                rows,
                d1_engine,
                batch_size=args.d1_batch_size,
                teacher_model='LiquidAI/d1-2B',
                only_missing_probs=False,
            )
            d1_probs = [torch.tensor(r['teacher_probabilities'], dtype=torch.float32) for r in scored]
            m_d1 = _compute_metrics(
                rows, d1_probs, targets[name],
                is_probs=True,
                temperatures_by_options=None,
                margin_threshold=margin_tau,
                fast_threshold=fast_tau,
            )
            m_d1['sec'] = round(time.time() - ts, 2)
            report['splits'][name]['d1_2b_teacher'] = m_d1
            print(json.dumps({'event': 'eval_done', 'model': 'd1_2b_teacher', 'split': name, 'overall': m_d1['overall'], 'sec': m_d1['sec']}), flush=True)
        del d1_engine
        gc.collect()
        torch.cuda.empty_cache()

    out_path = Path(args.out_json)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'event': 'eval_all_done', 'out_json': str(out_path)}), flush=True)
    return report


if __name__ == '__main__':
    main()
