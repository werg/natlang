"""Resumable Vision Bridge alignment trainer (projector + visual-presence-gated LoRA; FP32 master, BF16 compute).

Aligns ``LFM3-VL-2B``'s 25M multimodal projector plus optional visual-presence-gated LoRA adapters
onto any frozen ``LFM3-1.7B`` / Natlang ``checkpoint.pt`` with zero mutation to base language weights
and bit-exact text-only invariance (``max_text_logit_diff == 0.0``).

Supports:
- Cross-entropy alignment on real-image JSONL manifests (``image_path``, ``prompt``, ``answer``).
- Online KL distillation from frozen unmodified ``LFM3-VL-2B`` (``--teacher-vl-model``).
- Offline sparse top-K KL distillation (``teacher_topk_ids`` / ``teacher_topk_logprobs`` in manifest or ``.pt`` sidecar).
- Built-in held-out visual CE & exact-match eval, deterministic synthetic invoice sanity check with
  real-vs-blank visual sensitivity (``real_vs_blank_ce_delta``), and bit-exact text-only logit
  invariance check (``--eval-every``, ``--eval-only``).

Run via ``python -m natlang_neuralese.vision.align_projector --help``.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

import torch
import torch.nn.functional as F
from torch import nn

from ..common.code_provenance import code_provenance
from ..common.jsonio import json_line, read_jsonl, utc_now_iso, write_json_durable
from .bridge import (
    DEFAULT_MAX_PIXELS,
    DEFAULT_MIN_PIXELS,
    DEFAULT_VISUAL_LORA_ALPHA,
    DEFAULT_VISUAL_LORA_TARGETS,
    IMAGE_TOKEN_ID,
    VISION_END_TOKEN_ID,
    VISION_START_TOKEN_ID,
    Lfm3VisionBridge,
    Lfm3WithVisionBridge,
    _atomic_torch_save,
    count_image_tokens,
    load_language_backbone_frozen,
    parse_visual_lora_targets,
    patchify_image,
    resolve_vl_base,
)

TRAINER_STATE_SCHEMA = "natlang.vision-bridge-trainer-state/1"

# Minimal 5x7 uppercase/digit/symbol bitmap font for zero-dependency synthetic invoice sanity check.
_FONT_5X7: dict[str, tuple[str, ...]] = {
    " ": ("00000", "00000", "00000", "00000", "00000", "00000", "00000"),
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "C": ("01111", "10000", "10000", "10000", "10000", "10000", "01111"),
    "D": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "F": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "G": ("01111", "10000", "10000", "10011", "10001", "10001", "01111"),
    "H": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "I": ("11111", "00100", "00100", "00100", "00100", "00100", "11111"),
    "J": ("00111", "00010", "00010", "00010", "10010", "10010", "01100"),
    "K": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "L": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "M": ("10001", "11011", "10101", "10101", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "O": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "Q": ("01110", "10001", "10001", "10001", "10101", "10010", "01101"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "S": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
    "U": ("10001", "10001", "10001", "10001", "10001", "10001", "01110"),
    "V": ("10001", "10001", "10001", "10001", "10001", "01010", "00100"),
    "W": ("10001", "10001", "10001", "10101", "10101", "11011", "10001"),
    "X": ("10001", "10001", "01010", "00100", "01010", "10001", "10001"),
    "Y": ("10001", "10001", "01010", "00100", "00100", "00100", "00100"),
    "Z": ("11111", "00001", "00010", "00100", "01000", "10000", "11111"),
    "0": ("01110", "10011", "10101", "10101", "11001", "10001", "01110"),
    "1": ("00100", "01100", "00100", "00100", "00100", "00100", "01110"),
    "2": ("01110", "10001", "00001", "00110", "01000", "10000", "11111"),
    "3": ("11110", "00001", "00001", "01110", "00001", "00001", "11110"),
    "4": ("00010", "00110", "01010", "10010", "11111", "00010", "00010"),
    "5": ("11111", "10000", "11110", "00001", "00001", "10001", "01110"),
    "6": ("01110", "10000", "11110", "10001", "10001", "10001", "01110"),
    "7": ("11111", "00001", "00010", "00100", "01000", "01000", "01000"),
    "8": ("01110", "10001", "10001", "01110", "10001", "10001", "01110"),
    "9": ("01110", "10001", "10001", "01111", "00001", "00001", "01110"),
    ":": ("00000", "00100", "00100", "00000", "00100", "00100", "00000"),
    ".": ("00000", "00000", "00000", "00000", "00000", "01100", "01100"),
    "-": ("00000", "00000", "00000", "11111", "00000", "00000", "00000"),
    "#": ("01010", "01010", "11111", "01010", "11111", "01010", "01010"),
    "$": ("00100", "01111", "10100", "01110", "00101", "11110", "00100"),
}


def render_bitmap_text_image(
    lines: Sequence[str],
    *,
    height: int = 256,
    width: int = 512,
    scale: int = 3,
    margin_x: int = 24,
    margin_y: int = 28,
    line_gap: int = 16,
) -> torch.Tensor:
    """Render clean high-contrast black-on-white RGB ``(3, H, W)`` uint8 tensor with zero external deps."""
    canvas = torch.full((3, height, width), 255, dtype=torch.uint8)
    y = margin_y
    char_w = 5 * scale
    char_h = 7 * scale
    char_step = char_w + scale
    for line in lines:
        x = margin_x
        for ch in line.upper():
            glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
            for row_idx, bits in enumerate(glyph):
                for col_idx, bit in enumerate(bits):
                    if bit == "1":
                        y0 = y + row_idx * scale
                        x0 = x + col_idx * scale
                        y1 = min(height, y0 + scale)
                        x1 = min(width, x0 + scale)
                        if y0 < height and x0 < width:
                            canvas[:, y0:y1, x0:x1] = 0
            x += char_step
            if x + char_w >= width:
                break
        y += char_h + line_gap
        if y + char_h >= height:
            break
    return canvas


def render_synthetic_invoice_sanity_cases() -> list[dict[str, Any]]:
    """Deterministic synthetic invoice sanity cases (for diagnostics/eval ONLY, never training)."""
    image = render_bitmap_text_image(
        [
            "INVOICE #4821",
            "VENDOR: ACME CLOUD",
            "DATE: 2026-12-03",
            "TOTAL: $1250.00",
        ]
    )
    return [
        {
            "id": "sanity-invoice-vendor",
            "image": image,
            "prompt": "What is the vendor name shown on this invoice? Answer with only the vendor name.",
            "answer": "ACME CLOUD",
            "answers": ["ACME CLOUD", "Acme Cloud"],
        },
        {
            "id": "sanity-invoice-total",
            "image": image,
            "prompt": "What is the total amount shown on this invoice? Answer with only the total.",
            "answer": "$1250.00",
            "answers": ["$1250.00", "1250.00", "$1,250.00"],
        },
        {
            "id": "sanity-invoice-number",
            "image": image,
            "prompt": "What is the invoice number? Answer with only the number.",
            "answer": "4821",
            "answers": ["4821", "#4821"],
        },
    ]


def normalize_eval_text(text: str) -> str:
    """Normalize short visual QA predictions for exact-match reporting."""
    cleaned = text.strip()
    if "</think>" in cleaned:
        cleaned = cleaned.split("</think>")[-1].strip()
    cleaned = re.sub(r"\s+", " ", cleaned).strip().strip(".,;:\"'`")
    return cleaned.lower()


def _special_token_id(tokenizer: Any, token: str, fallback: int) -> int:
    if hasattr(tokenizer, "convert_tokens_to_ids"):
        tid = tokenizer.convert_tokens_to_ids(token)
        if isinstance(tid, int) and tid >= 0:
            return tid
    return fallback


def _encode_no_special(tokenizer: Any, text: str) -> list[int]:
    if not text:
        return []
    return list(tokenizer.encode(text, add_special_tokens=False))


def build_visual_chat_tokens(
    tokenizer: Any,
    *,
    prompt: str,
    num_image_tokens: int,
    answer: str | None = None,
    image_token_id: int = IMAGE_TOKEN_ID,
    vision_start_token_id: int = VISION_START_TOKEN_ID,
    vision_end_token_id: int = VISION_END_TOKEN_ID,
    max_seq_len: int | None = None,
) -> tuple[list[int], list[int], int]:
    """Render an LFM3-VL user+assistant sequence with prompt masked (-100) and only answer+EOS supervised.

    Empty ``<think></think>`` sits in the masked prompt prefix so empty think blocks are never trained as targets.
    Returns ``(input_ids, labels, prompt_len)``.
    """
    bos_id = getattr(tokenizer, "bos_token_id", None)
    im_start_id = _special_token_id(tokenizer, "<|im_start|>", 124899)
    im_end_id = _special_token_id(tokenizer, "<|im_end|>", getattr(tokenizer, "eos_token_id", 124900) or 124900)
    think_open_id = _special_token_id(tokenizer, "<think>", 124901)
    think_close_id = _special_token_id(tokenizer, "</think>", 124902)

    prompt_ids: list[int] = []
    if isinstance(bos_id, int) and bos_id >= 0:
        prompt_ids.append(bos_id)
    prompt_ids.append(im_start_id)
    prompt_ids.extend(_encode_no_special(tokenizer, "user\n"))
    prompt_ids.append(int(vision_start_token_id))
    prompt_ids.extend([int(image_token_id)] * int(num_image_tokens))
    prompt_ids.append(int(vision_end_token_id))
    prompt_ids.extend(_encode_no_special(tokenizer, prompt))
    prompt_ids.append(im_end_id)
    prompt_ids.extend(_encode_no_special(tokenizer, "\n"))
    prompt_ids.append(im_start_id)
    prompt_ids.extend(_encode_no_special(tokenizer, "assistant\n"))
    prompt_ids.append(think_open_id)
    prompt_ids.append(think_close_id)

    prompt_len = len(prompt_ids)
    if answer is None:
        return prompt_ids, [-100] * prompt_len, prompt_len

    answer_ids = _encode_no_special(tokenizer, answer) + [im_end_id]
    if max_seq_len is not None and prompt_len + len(answer_ids) > max_seq_len:
        available = max_seq_len - prompt_len
        if available <= 1:
            raise ValueError(
                f"prompt length ({prompt_len}, including {num_image_tokens} image tokens) leaves no room "
                f"within max_seq_len={max_seq_len}"
            )
        answer_ids = answer_ids[: available - 1] + [im_end_id]

    input_ids = prompt_ids + answer_ids
    labels = [-100] * prompt_len + answer_ids
    return input_ids, labels, prompt_len


def compute_alignment_loss(
    student_logits: torch.Tensor,
    labels: torch.LongTensor,
    *,
    teacher_logits: torch.Tensor | None = None,
    teacher_topk_ids: torch.LongTensor | None = None,
    teacher_topk_logprobs: torch.Tensor | None = None,
    ce_weight: float = 1.0,
    kl_weight: float = 0.0,
    kl_temperature: float = 1.0,
    kl_topk: int = 0,
) -> tuple[torch.Tensor, dict[str, float]]:
    """Compute FP32-accumulated CE + optional online/offline forward KL over supervised answer tokens."""
    if student_logits.ndim != 3 or labels.ndim != 2:
        raise ValueError(
            f"expected student_logits (B, S, V) and labels (B, S), got {tuple(student_logits.shape)} and {tuple(labels.shape)}"
        )
    if kl_temperature <= 0.0:
        raise ValueError(f"kl_temperature must be > 0, got {kl_temperature}")

    shift_logits = student_logits[:, :-1, :].float()
    shift_labels = labels[:, 1:]
    valid_mask = shift_labels != -100
    num_tokens = int(valid_mask.sum().item())
    if num_tokens == 0:
        zero = student_logits.sum() * 0.0
        return zero, {"loss": 0.0, "ce_loss": 0.0, "kl_loss": 0.0, "supervised_tokens": 0.0}

    ce_loss = F.cross_entropy(
        shift_logits.reshape(-1, shift_logits.shape[-1]),
        shift_labels.reshape(-1),
        ignore_index=-100,
        reduction="mean",
    )

    kl_loss = student_logits.new_zeros((), dtype=torch.float32)
    if kl_weight > 0.0:
        inv_t = 1.0 / float(kl_temperature)
        valid_student = shift_logits[valid_mask]  # [N_valid, V]
        if teacher_logits is not None:
            shift_teacher = teacher_logits[:, :-1, :].detach().float()
            valid_teacher = shift_teacher[valid_mask]
            if kl_topk > 0 and kl_topk < valid_teacher.shape[-1]:
                t_vals, t_idx = torch.topk(valid_teacher * inv_t, k=kl_topk, dim=-1)
                t_logp = F.log_softmax(t_vals, dim=-1)
                t_probs = t_logp.exp()
                s_logp_full = F.log_softmax(valid_student * inv_t, dim=-1)
                s_logp = s_logp_full.gather(dim=-1, index=t_idx)
                kl_per_tok = (t_probs * (t_logp - s_logp)).sum(dim=-1)
            else:
                t_logp = F.log_softmax(valid_teacher * inv_t, dim=-1)
                s_logp = F.log_softmax(valid_student * inv_t, dim=-1)
                kl_per_tok = F.kl_div(s_logp, t_logp, log_target=True, reduction="none").sum(dim=-1)
            kl_loss = kl_per_tok.mean() * (float(kl_temperature) ** 2)
        elif teacher_topk_ids is not None and teacher_topk_logprobs is not None:
            ids = teacher_topk_ids.to(device=valid_student.device, dtype=torch.long)
            t_raw = teacher_topk_logprobs.to(device=valid_student.device, dtype=torch.float32)
            if ids.shape[0] != valid_student.shape[0]:
                raise ValueError(
                    f"offline teacher_topk_ids length ({ids.shape[0]}) != supervised token count ({valid_student.shape[0]})"
                )
            t_logp = F.log_softmax(t_raw * inv_t, dim=-1)
            t_probs = t_logp.exp()
            s_logp_full = F.log_softmax(valid_student * inv_t, dim=-1)
            s_logp = s_logp_full.gather(dim=-1, index=ids)
            kl_loss = (t_probs * (t_logp - s_logp)).sum(dim=-1).mean() * (float(kl_temperature) ** 2)

    total = float(ce_weight) * ce_loss + float(kl_weight) * kl_loss
    return total, {
        "loss": float(total.detach().item()),
        "ce_loss": float(ce_loss.detach().item()),
        "kl_loss": float(kl_loss.detach().item()),
        "supervised_tokens": float(num_tokens),
    }


def _load_offline_teacher_topk(
    row: dict[str, Any],
    manifest_dir: Path,
) -> tuple[torch.LongTensor | None, torch.Tensor | None]:
    if "teacher_topk_ids" in row and "teacher_topk_logprobs" in row:
        return (
            torch.tensor(row["teacher_topk_ids"], dtype=torch.long),
            torch.tensor(row["teacher_topk_logprobs"], dtype=torch.float32),
        )
    sidecar = row.get("teacher_logits_path")
    if sidecar:
        p = Path(sidecar)
        if not p.is_absolute():
            p = manifest_dir / p
        blob = torch.load(p, map_location="cpu", weights_only=True)
        return blob["topk_ids"].long(), blob["topk_logprobs"].float()
    return None, None


def _resolve_image_path(row: dict[str, Any], manifest_dir: Path) -> Path:
    raw = row.get("image_path")
    if not raw:
        raise ValueError(f"manifest row is missing 'image_path': {row}")
    p = Path(raw)
    return p if p.is_absolute() else (manifest_dir / p)


@torch.no_grad()
def measure_text_invariance(
    wrapped: Lfm3WithVisionBridge,
    tokenizer: Any,
    prompts: Sequence[str] | None = None,
    *,
    device: torch.device | str = "cpu",
    use_bf16_autocast: bool = False,
) -> dict[str, Any]:
    """Prove bit-exact text-only invariance: ``max_text_logit_diff == 0.0`` when ``pixel_values=None``."""
    test_prompts = list(
        prompts
        or (
            "Write a Python function that computes the greatest common divisor of two integers.",
            "Summarize the key clauses to review in a software license agreement.",
            "2 + 2 * 17 =",
        )
    )
    wrapped.eval()
    max_diff = 0.0
    checked_tokens = 0
    dev = torch.device(device)
    for text in test_prompts:
        ids = _encode_no_special(tokenizer, text)
        if not ids:
            ids = [1, 2, 3, 4]
        input_ids = torch.tensor([ids], dtype=torch.long, device=dev)
        with torch.amp.autocast(device_type=dev.type, dtype=torch.bfloat16, enabled=use_bf16_autocast):
            with wrapped.vision_bridge.visual_lora_active(False):
                direct_logits = wrapped.language_model(input_ids=input_ids).logits.float()
            bridge_logits = wrapped(input_ids=input_ids, pixel_values=None, image_grid_thw=None).logits.float()
        diff = float((bridge_logits - direct_logits).abs().max().item())
        max_diff = max(max_diff, diff)
        checked_tokens += len(ids)
    gate_leaked = bool(wrapped.vision_bridge.visual_lora_enabled)
    return {
        "max_text_logit_diff": max_diff,
        "bit_exact": (max_diff == 0.0) and (not gate_leaked),
        "visual_lora_active_after": gate_leaked,
        "prompts_checked": len(test_prompts),
        "tokens_checked": checked_tokens,
    }


@torch.no_grad()
def evaluate_visual_alignment(
    wrapped: Lfm3WithVisionBridge,
    tokenizer: Any,
    *,
    eval_manifest: str | Path | None = None,
    device: torch.device | str = "cpu",
    min_pixels: int = DEFAULT_MIN_PIXELS,
    max_pixels: int = 512 * 512,
    max_seq_len: int = 2048,
    eval_max_examples: int = 64,
    eval_generate: bool = True,
    eval_gen_limit: int = 32,
    max_new_tokens: int = 48,
    use_bf16_autocast: bool = False,
) -> dict[str, Any]:
    """Run (a) held-out real visual CE & exact-match, (b) synthetic invoice sanity, (c) text-invariance."""
    dev = torch.device(device)
    was_proj_training = wrapped.vision_bridge.multi_modal_projector.training
    wrapped.eval()

    def _eval_case(
        image_source: Any,
        prompt: str,
        answer: str,
        accepted_answers: Sequence[str],
        do_generate: bool,
    ) -> dict[str, Any]:
        pv, grid = patchify_image(image_source, min_pixels=min_pixels, max_pixels=max_pixels)
        n_img = count_image_tokens(grid, merge_size=wrapped.vision_bridge.merge_size)[0]
        input_ids_list, labels_list, prompt_len = build_visual_chat_tokens(
            tokenizer,
            prompt=prompt,
            num_image_tokens=n_img,
            answer=answer,
            image_token_id=wrapped.vision_bridge.image_token_id,
            vision_start_token_id=wrapped.vision_bridge.vision_start_token_id,
            vision_end_token_id=wrapped.vision_bridge.vision_end_token_id,
            max_seq_len=max_seq_len,
        )
        input_ids = torch.tensor([input_ids_list], dtype=torch.long, device=dev)
        labels = torch.tensor([labels_list], dtype=torch.long, device=dev)
        pv_dev = pv.to(device=dev)
        grid_dev = grid.to(device=dev)

        with torch.amp.autocast(device_type=dev.type, dtype=torch.bfloat16, enabled=use_bf16_autocast):
            out = wrapped(input_ids=input_ids, pixel_values=pv_dev, image_grid_thw=grid_dev)
            _, metrics = compute_alignment_loss(out.logits, labels, ce_weight=1.0, kl_weight=0.0)

        gen_text = None
        exact_match = None
        contains_match = None
        if do_generate and hasattr(wrapped.language_model, "generate"):
            prompt_ids = input_ids[:, :prompt_len]
            im_end_id = _special_token_id(tokenizer, "<|im_end|>", getattr(tokenizer, "eos_token_id", 124900) or 124900)
            with torch.amp.autocast(device_type=dev.type, dtype=torch.bfloat16, enabled=use_bf16_autocast):
                gen_out = wrapped.generate(
                    input_ids=prompt_ids,
                    pixel_values=pv_dev,
                    image_grid_thw=grid_dev,
                    max_new_tokens=max_new_tokens,
                    do_sample=False,
                    eos_token_id=im_end_id,
                    pad_token_id=getattr(tokenizer, "pad_token_id", im_end_id),
                )
            # When generate() receives inputs_embeds, HF returns only newly generated token IDs (or full seq).
            if gen_out.shape[1] > prompt_len and torch.equal(gen_out[:, :prompt_len], prompt_ids):
                new_ids = gen_out[0, prompt_len:].tolist()
            else:
                new_ids = gen_out[0].tolist()
            gen_text = tokenizer.decode(new_ids, skip_special_tokens=True) if hasattr(tokenizer, "decode") else ""
            norm_pred = normalize_eval_text(gen_text)
            norm_targets = [normalize_eval_text(a) for a in accepted_answers if a]
            exact_match = any(norm_pred == tgt for tgt in norm_targets)
            contains_match = any(tgt in norm_pred for tgt in norm_targets if tgt)

        return {
            "ce_loss": metrics["ce_loss"],
            "tokens": int(metrics["supervised_tokens"]),
            "prediction": gen_text,
            "exact_match": exact_match,
            "contains_match": contains_match,
        }

    # (a) Held-out real-image visual eval
    held_report: dict[str, Any] = {"evaluated": 0}
    if eval_manifest is not None:
        manifest_path = Path(eval_manifest)
        manifest_dir = manifest_path.parent
        rows = read_jsonl(manifest_path)[:eval_max_examples]
        ce_sum = 0.0
        tok_sum = 0
        em_hits = 0
        contains_hits = 0
        gen_count = 0
        per_task: dict[str, dict[str, float]] = {}
        for idx, row in enumerate(rows):
            img_path = _resolve_image_path(row, manifest_dir)
            ans = str(row["answer"])
            accepted = list(row.get("answers") or [ans])
            res = _eval_case(
                img_path,
                str(row["prompt"]),
                ans,
                accepted,
                do_generate=eval_generate and idx < eval_gen_limit,
            )
            ce_sum += res["ce_loss"] * res["tokens"]
            tok_sum += res["tokens"]
            task_type = str(row.get("task_type") or "unknown")
            bucket = per_task.setdefault(task_type, {"ce_sum": 0.0, "tokens": 0.0, "em": 0.0, "gen": 0.0})
            bucket["ce_sum"] += res["ce_loss"] * res["tokens"]
            bucket["tokens"] += res["tokens"]
            if res["exact_match"] is not None:
                gen_count += 1
                bucket["gen"] += 1
                if res["exact_match"]:
                    em_hits += 1
                    bucket["em"] += 1
                if res["contains_match"]:
                    contains_hits += 1
        mean_ce = ce_sum / max(tok_sum, 1)
        held_report = {
            "evaluated": len(rows),
            "supervised_tokens": tok_sum,
            "visual_ce": mean_ce,
            "visual_ppl": math.exp(min(mean_ce, 20.0)),
            "generated": gen_count,
            "exact_match": (em_hits / gen_count) if gen_count else None,
            "contains_match": (contains_hits / gen_count) if gen_count else None,
            "by_task_type": {
                k: {
                    "visual_ce": v["ce_sum"] / max(v["tokens"], 1.0),
                    "exact_match": (v["em"] / v["gen"]) if v["gen"] else None,
                }
                for k, v in sorted(per_task.items())
            },
        }

    # (b) Synthetic invoice sanity check + real-vs-blank visual sensitivity check
    sanity_cases = render_synthetic_invoice_sanity_cases()
    sanity_results = []
    blank_ce_sum = 0.0
    blank_tok_sum = 0
    for case in sanity_cases:
        res = _eval_case(
            case["image"],
            case["prompt"],
            case["answer"],
            case["answers"],
            do_generate=eval_generate,
        )
        blank_image = torch.zeros_like(case["image"])
        blank_res = _eval_case(
            blank_image,
            case["prompt"],
            case["answer"],
            case["answers"],
            do_generate=False,
        )
        blank_ce_sum += blank_res["ce_loss"] * blank_res["tokens"]
        blank_tok_sum += blank_res["tokens"]
        case_delta = blank_res["ce_loss"] - res["ce_loss"]
        sanity_results.append(
            {
                "id": case["id"],
                "target": case["answer"],
                **res,
                "blank_ce_loss": blank_res["ce_loss"],
                "real_vs_blank_ce_delta": case_delta,
            }
        )
    sanity_ce = sum(r["ce_loss"] * r["tokens"] for r in sanity_results) / max(sum(r["tokens"] for r in sanity_results), 1)
    blank_sanity_ce = blank_ce_sum / max(blank_tok_sum, 1)
    real_vs_blank_ce_delta = blank_sanity_ce - sanity_ce
    sanity_em = (
        sum(1 for r in sanity_results if r["exact_match"]) / len(sanity_results)
        if all(r["exact_match"] is not None for r in sanity_results)
        else None
    )

    # (c) Bit-exact text-only invariance
    text_invariance = measure_text_invariance(
        wrapped, tokenizer, device=dev, use_bf16_autocast=use_bf16_autocast
    )

    if was_proj_training:
        wrapped.train(True)

    return {
        "held_visual": held_report,
        "synthetic_invoice_sanity": {
            "visual_ce": sanity_ce,
            "blank_visual_ce": blank_sanity_ce,
            "real_vs_blank_ce_delta": real_vs_blank_ce_delta,
            "visual_delta_ce": real_vs_blank_ce_delta,
            "exact_match": sanity_em,
            "cases": sanity_results,
        },
        "text_invariance": text_invariance,
    }


@dataclass
class AlignConfig:
    train_manifest: str | None = None
    eval_manifest: str | None = None
    out_dir: str = "vision-bridge-run"
    vl_model_path: str | None = None
    base_model_path: str | None = None
    target_checkpoint: str | None = None
    init_bridge_checkpoint: str | None = None
    teacher_vl_model: str | None = None
    resume: bool = False
    eval_only: bool = False
    train_vision_top_layers: int = 0
    visual_lora_rank: int = 32
    visual_lora_alpha: float = DEFAULT_VISUAL_LORA_ALPHA
    visual_lora_lr: float | None = None
    visual_lora_targets: tuple[str, ...] = DEFAULT_VISUAL_LORA_TARGETS
    ce_weight: float = 1.0
    kl_weight: float = 0.0
    kl_temperature: float = 1.0
    kl_topk: int = 64
    lr: float = 2e-4
    min_lr_ratio: float = 0.1
    weight_decay: float = 0.01
    warmup_steps: int = 50
    max_steps: int = 1000
    grad_accum: int = 8
    grad_clip: float = 1.0
    min_pixels: int = DEFAULT_MIN_PIXELS
    max_pixels: int = 512 * 512
    max_seq_len: int = 2048
    eval_every: int = 100
    save_every: int = 200
    eval_max_examples: int = 64
    eval_gen_limit: int = 32
    max_new_tokens: int = 48
    eval_generate: bool = True
    seed: int = 42
    device: str = "auto"
    no_bf16_autocast: bool = False


def _build_lr_lambda(warmup_steps: int, max_steps: int, min_lr_ratio: float):
    def lr_lambda(step: int) -> float:
        if warmup_steps > 0 and step < warmup_steps:
            return float(step + 1) / float(max(1, warmup_steps))
        if max_steps <= warmup_steps:
            return 1.0
        progress = min(1.0, float(step - warmup_steps) / float(max(1, max_steps - warmup_steps)))
        cosine = 0.5 * (1.0 + math.cos(math.pi * progress))
        return float(min_lr_ratio) + (1.0 - float(min_lr_ratio)) * cosine

    return lr_lambda


def _load_frozen_teacher_vl(teacher_path: str, device: torch.device) -> nn.Module:
    from transformers import AutoModelForImageTextToText

    resolved = resolve_vl_base(teacher_path)
    teacher = AutoModelForImageTextToText.from_pretrained(
        resolved,
        dtype=torch.bfloat16,
        device_map={"": device},
        trust_remote_code=True,
    )
    teacher.eval()
    for param in teacher.parameters():
        param.requires_grad_(False)
    return teacher


def _capture_rng_state(device: torch.device) -> dict[str, Any]:
    state: dict[str, Any] = {
        "python": random.getstate(),
        "torch_cpu": torch.get_rng_state(),
    }
    if device.type == "cuda" and torch.cuda.is_available():
        state["torch_cuda"] = torch.cuda.get_rng_state(device)
    return state


def _restore_rng_state(state: dict[str, Any], device: torch.device) -> None:
    if "python" in state:
        random.setstate(state["python"])
    if "torch_cpu" in state:
        torch.set_rng_state(state["torch_cpu"])
    if device.type == "cuda" and "torch_cuda" in state and torch.cuda.is_available():
        torch.cuda.set_rng_state(state["torch_cuda"], device)


def _save_trainer_state(
    path: Path,
    *,
    bridge: Lfm3VisionBridge,
    optimizer: torch.optim.Optimizer,
    scheduler: torch.optim.lr_scheduler.LRScheduler,
    step: int,
    epoch: int,
    row_cursor: int,
    best_eval_ce: float | None,
    target_policy_sha256: str,
    device: torch.device,
) -> None:
    payload = {
        "schema": TRAINER_STATE_SCHEMA,
        "code_provenance": code_provenance(),
        "created_at": utc_now_iso(),
        "target_policy_sha256": target_policy_sha256,
        "trainable_mode": bridge.trainable_mode,
        "train_vision_top_layers": bridge.train_vision_top_layers,
        "step": int(step),
        "epoch": int(epoch),
        "row_cursor": int(row_cursor),
        "best_eval_ce": best_eval_ce,
        "projector_fp32_state": {
            k: v.detach().cpu().to(torch.float32)
            for k, v in bridge.multi_modal_projector.state_dict().items()
        },
        "vision_layer_fp32_state": bridge._trainable_vision_state(torch.float32),
        "visual_lora_config": bridge.visual_lora_config(),
        "visual_lora_fp32_state": bridge.visual_lora_state_dict(save_dtype=torch.float32),
        "optimizer_state": optimizer.state_dict(),
        "scheduler_state": scheduler.state_dict(),
        "rng_state": _capture_rng_state(device),
    }
    _atomic_torch_save(payload, path)


def _load_trainer_state(
    path: Path,
    *,
    bridge: Lfm3VisionBridge,
    optimizer: torch.optim.Optimizer,
    scheduler: torch.optim.lr_scheduler.LRScheduler,
    expected_policy_sha256: str,
    device: torch.device,
) -> tuple[int, int, int, float | None]:
    payload = torch.load(path, map_location="cpu", weights_only=False)
    if not isinstance(payload, dict) or payload.get("schema") != TRAINER_STATE_SCHEMA:
        raise ValueError(f"invalid trainer state schema in {path}")
    recorded_sha = payload.get("target_policy_sha256")
    if recorded_sha != expected_policy_sha256:
        raise ValueError(
            f"refusing resume across target policies: trainer state has {recorded_sha!r}, "
            f"current target checkpoint has {expected_policy_sha256!r}"
        )
    with torch.no_grad():
        for name, param in bridge.multi_modal_projector.named_parameters():
            param.copy_(payload["projector_fp32_state"][name].to(device=param.device, dtype=torch.float32))
        vis_override = payload.get("vision_layer_fp32_state") or {}
        if vis_override:
            vis_params = dict(bridge.vision_tower.named_parameters())
            for name, tensor in vis_override.items():
                vis_params[name].copy_(tensor.to(device=vis_params[name].device, dtype=torch.float32))
    vlora_override = payload.get("visual_lora_fp32_state") or {}
    if bridge.has_visual_lora:
        if not vlora_override:
            raise ValueError(f"refusing resume: trainer state {path} is missing visual_lora_fp32_state")
        vlora_cfg = payload.get("visual_lora_config") or {}
        bridge.load_visual_lora_state_dict(
            vlora_override,
            alpha=vlora_cfg.get("alpha"),
            strict=True,
        )
    elif vlora_override:
        raise ValueError(
            f"refusing resume: trainer state {path} has visual_lora_fp32_state but bridge has visual_lora_rank=0"
        )
    optimizer.load_state_dict(payload["optimizer_state"])
    scheduler.load_state_dict(payload["scheduler_state"])
    _restore_rng_state(payload.get("rng_state") or {}, device)
    return (
        int(payload["step"]),
        int(payload.get("epoch", 0)),
        int(payload.get("row_cursor", 0)),
        payload.get("best_eval_ce"),
    )


def run_projector_alignment(
    cfg: AlignConfig,
    *,
    wrapped: Lfm3WithVisionBridge | None = None,
    tokenizer: Any = None,
    target_policy_sha256: str | None = None,
    teacher_model: nn.Module | None = None,
) -> dict[str, Any]:
    """Execute resumable FP32-master / BF16-compute projector alignment (or ``--eval-only``)."""
    out_dir = Path(cfg.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    if cfg.device == "auto":
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    else:
        device = torch.device(cfg.device)
    use_bf16_autocast = (not cfg.no_bf16_autocast) and (device.type in ("cuda", "cpu"))

    random.seed(cfg.seed)
    torch.manual_seed(cfg.seed)

    if wrapped is None or tokenizer is None:
        lang_model, tokenizer, loaded_sha = load_language_backbone_frozen(
            cfg.base_model_path,
            checkpoint_path=cfg.target_checkpoint,
            device=device,
            dtype=torch.bfloat16,
        )
        target_policy_sha256 = target_policy_sha256 or loaded_sha
        trainable_mode = "frozen" if cfg.eval_only else (
            "projector_and_vision_top" if cfg.train_vision_top_layers > 0 else "projector_only"
        )
        bridge = Lfm3VisionBridge.from_vl_pretrained(
            cfg.vl_model_path,
            bridge_checkpoint=cfg.init_bridge_checkpoint,
            device=device,
            vision_dtype=torch.bfloat16,
            projector_dtype=torch.float32,
            trainable_mode=trainable_mode,
            train_vision_top_layers=0 if cfg.eval_only else cfg.train_vision_top_layers,
            visual_lora_rank=0 if cfg.eval_only else cfg.visual_lora_rank,
            visual_lora_alpha=cfg.visual_lora_alpha,
            visual_lora_targets=cfg.visual_lora_targets,
        )
        wrapped = Lfm3WithVisionBridge(lang_model, bridge)
    else:
        target_policy_sha256 = target_policy_sha256 or "in-memory"
        wrapped.to(device=device)

    # Hard guard: language backbone base weights MUST be 100% frozen.
    unfrozen_lang = [n for n, p in wrapped.language_model.named_parameters() if p.requires_grad]
    if unfrozen_lang:
        raise RuntimeError(f"language backbone has unfrozen parameters: {unfrozen_lang[:8]}")

    if cfg.eval_only:
        report = evaluate_visual_alignment(
            wrapped,
            tokenizer,
            eval_manifest=cfg.eval_manifest,
            device=device,
            min_pixels=cfg.min_pixels,
            max_pixels=cfg.max_pixels,
            max_seq_len=cfg.max_seq_len,
            eval_max_examples=cfg.eval_max_examples,
            eval_generate=cfg.eval_generate,
            eval_gen_limit=cfg.eval_gen_limit,
            max_new_tokens=cfg.max_new_tokens,
            use_bf16_autocast=use_bf16_autocast,
        )
        report["code_provenance"] = code_provenance()
        report["target_policy_sha256"] = target_policy_sha256
        report["visual_lora_config"] = wrapped.vision_bridge.visual_lora_config()
        write_json_durable(out_dir / "eval_report.json", report)
        if not report["text_invariance"]["bit_exact"]:
            raise RuntimeError(
                f"text invariance violated: max_text_logit_diff={report['text_invariance']['max_text_logit_diff']}"
            )
        return report

    if not cfg.train_manifest:
        raise ValueError("--train-manifest is required unless --eval-only is set")

    manifest_path = Path(cfg.train_manifest)
    manifest_dir = manifest_path.parent
    train_rows = read_jsonl(manifest_path)
    if not train_rows:
        raise ValueError(f"train manifest is empty: {manifest_path}")

    # Verify all trainable parameters are in FP32 master precision (AGENTS.md precision rule).
    trainable_params = wrapped.vision_bridge.trainable_parameters()
    if not trainable_params:
        raise RuntimeError("no trainable parameters in vision_bridge")
    for param in trainable_params:
        if param.dtype != torch.float32:
            raise RuntimeError(
                f"trainable parameter must stay in FP32 master weights, got {param.dtype}"
            )

    if teacher_model is None and cfg.teacher_vl_model and cfg.kl_weight > 0.0:
        teacher_model = _load_frozen_teacher_vl(cfg.teacher_vl_model, device=device)

    proj_params = wrapped.vision_bridge.projector_and_vision_trainable_parameters()
    vlora_params = wrapped.vision_bridge.visual_lora_trainable_parameters()
    param_groups: list[dict[str, Any]] = []
    if proj_params:
        param_groups.append({"params": proj_params, "lr": cfg.lr})
    if vlora_params:
        vlora_lr = cfg.lr if cfg.visual_lora_lr is None else float(cfg.visual_lora_lr)
        param_groups.append({"params": vlora_params, "lr": vlora_lr})
    optimizer = torch.optim.AdamW(
        param_groups,
        lr=cfg.lr,
        betas=(0.9, 0.95),
        weight_decay=cfg.weight_decay,
    )
    scheduler = torch.optim.lr_scheduler.LambdaLR(
        optimizer,
        lr_lambda=_build_lr_lambda(cfg.warmup_steps, cfg.max_steps, cfg.min_lr_ratio),
    )

    state_path = out_dir / "trainer_state.pt"
    bridge_path = out_dir / "vision-bridge.pt"
    best_bridge_path = out_dir / "vision-bridge.best.pt"
    metrics_path = out_dir / "metrics.jsonl"

    step = 0
    epoch = 0
    row_cursor = 0
    best_eval_ce: float | None = None

    if cfg.resume and state_path.is_file():
        step, epoch, row_cursor, best_eval_ce = _load_trainer_state(
            state_path,
            bridge=wrapped.vision_bridge,
            optimizer=optimizer,
            scheduler=scheduler,
            expected_policy_sha256=target_policy_sha256,
            device=device,
        )

    order = list(range(len(train_rows)))
    rng = random.Random(cfg.seed + epoch)
    rng.shuffle(order)

    def _next_row() -> dict[str, Any]:
        nonlocal epoch, row_cursor, order, rng
        if row_cursor >= len(order):
            epoch += 1
            row_cursor = 0
            order = list(range(len(train_rows)))
            rng = random.Random(cfg.seed + epoch)
            rng.shuffle(order)
        row = train_rows[order[row_cursor]]
        row_cursor += 1
        return row

    wrapped.train(True)
    last_eval: dict[str, Any] | None = None
    step_history: list[dict[str, Any]] = []
    start_time = time.monotonic()

    while step < cfg.max_steps:
        optimizer.zero_grad(set_to_none=True)
        accum_loss = 0.0
        accum_ce = 0.0
        accum_kl = 0.0
        accum_tokens = 0
        micro_used = 0

        for _ in range(cfg.grad_accum):
            row = _next_row()
            img_source = row.get("image") if "image" in row else _resolve_image_path(row, manifest_dir)
            pv, grid = patchify_image(img_source, min_pixels=cfg.min_pixels, max_pixels=cfg.max_pixels)
            n_img = count_image_tokens(grid, merge_size=wrapped.vision_bridge.merge_size)[0]
            input_ids_list, labels_list, _ = build_visual_chat_tokens(
                tokenizer,
                prompt=str(row["prompt"]),
                num_image_tokens=n_img,
                answer=str(row["answer"]),
                image_token_id=wrapped.vision_bridge.image_token_id,
                vision_start_token_id=wrapped.vision_bridge.vision_start_token_id,
                vision_end_token_id=wrapped.vision_bridge.vision_end_token_id,
                max_seq_len=cfg.max_seq_len,
            )
            input_ids = torch.tensor([input_ids_list], dtype=torch.long, device=device)
            labels = torch.tensor([labels_list], dtype=torch.long, device=device)
            pv_dev = pv.to(device=device)
            grid_dev = grid.to(device=device)

            teacher_logits = None
            offline_ids = None
            offline_lp = None
            if cfg.kl_weight > 0.0:
                if teacher_model is not None:
                    with torch.no_grad(), torch.amp.autocast(
                        device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16_autocast
                    ):
                        teacher_logits = teacher_model(
                            input_ids=input_ids,
                            pixel_values=pv_dev,
                            image_grid_thw=grid_dev,
                        ).logits
                else:
                    offline_ids, offline_lp = _load_offline_teacher_topk(row, manifest_dir)

            with torch.amp.autocast(
                device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16_autocast
            ):
                outputs = wrapped(
                    input_ids=input_ids,
                    pixel_values=pv_dev,
                    image_grid_thw=grid_dev,
                )
            loss, metrics = compute_alignment_loss(
                outputs.logits,
                labels,
                teacher_logits=teacher_logits,
                teacher_topk_ids=offline_ids,
                teacher_topk_logprobs=offline_lp,
                ce_weight=cfg.ce_weight,
                kl_weight=cfg.kl_weight,
                kl_temperature=cfg.kl_temperature,
                kl_topk=cfg.kl_topk,
            )
            if metrics["supervised_tokens"] <= 0:
                continue
            (loss / float(cfg.grad_accum)).backward()
            accum_loss += metrics["loss"]
            accum_ce += metrics["ce_loss"]
            accum_kl += metrics["kl_loss"]
            accum_tokens += int(metrics["supervised_tokens"])
            micro_used += 1

        if micro_used == 0:
            continue

        grad_norm = float(torch.nn.utils.clip_grad_norm_(trainable_params, cfg.grad_clip).item())
        optimizer.step()
        scheduler.step()
        step += 1

        last_lrs = scheduler.get_last_lr()
        record = {
            "step": step,
            "epoch": epoch,
            "lr": float(last_lrs[0]),
            **({"visual_lora_lr": float(last_lrs[-1])} if vlora_params else {}),
            "loss": accum_loss / micro_used,
            "ce_loss": accum_ce / micro_used,
            "kl_loss": accum_kl / micro_used,
            "grad_norm": grad_norm,
            "supervised_tokens": accum_tokens,
            "elapsed_s": round(time.monotonic() - start_time, 2),
            "ts": utc_now_iso(),
        }
        step_history.append(record)
        with metrics_path.open("a", encoding="utf-8") as handle:
            handle.write(json_line(record))

        should_eval = cfg.eval_every > 0 and (step % cfg.eval_every == 0 or step == cfg.max_steps)
        if should_eval:
            last_eval = evaluate_visual_alignment(
                wrapped,
                tokenizer,
                eval_manifest=cfg.eval_manifest,
                device=device,
                min_pixels=cfg.min_pixels,
                max_pixels=cfg.max_pixels,
                max_seq_len=cfg.max_seq_len,
                eval_max_examples=cfg.eval_max_examples,
                eval_generate=cfg.eval_generate,
                eval_gen_limit=cfg.eval_gen_limit,
                max_new_tokens=cfg.max_new_tokens,
                use_bf16_autocast=use_bf16_autocast,
            )
            if not last_eval["text_invariance"]["bit_exact"]:
                raise RuntimeError(
                    f"text invariance violated at step {step}: "
                    f"max_text_logit_diff={last_eval['text_invariance']['max_text_logit_diff']}"
                )
            eval_ce = last_eval["held_visual"].get("visual_ce")
            if eval_ce is None:
                eval_ce = last_eval["synthetic_invoice_sanity"]["visual_ce"]
            if best_eval_ce is None or eval_ce < best_eval_ce:
                best_eval_ce = float(eval_ce)
                wrapped.vision_bridge.save_checkpoint(
                    best_bridge_path,
                    target_policy_sha256=target_policy_sha256,
                    step=step,
                    save_dtype=torch.bfloat16,
                    extra_metadata={"best_eval_ce": best_eval_ce},
                )
            with metrics_path.open("a", encoding="utf-8") as handle:
                handle.write(json_line({"step": step, "event": "eval", "eval": last_eval, "ts": utc_now_iso()}))

        should_save = (cfg.save_every > 0 and step % cfg.save_every == 0) or step == cfg.max_steps
        if should_save:
            wrapped.vision_bridge.save_checkpoint(
                bridge_path,
                target_policy_sha256=target_policy_sha256,
                step=step,
                save_dtype=torch.bfloat16,
                extra_metadata={"best_eval_ce": best_eval_ce},
            )
            _save_trainer_state(
                state_path,
                bridge=wrapped.vision_bridge,
                optimizer=optimizer,
                scheduler=scheduler,
                step=step,
                epoch=epoch,
                row_cursor=row_cursor,
                best_eval_ce=best_eval_ce,
                target_policy_sha256=target_policy_sha256,
                device=device,
            )

    summary = {
        "schema": "natlang.vision-bridge-align-summary/1",
        "code_provenance": code_provenance(),
        "target_policy_sha256": target_policy_sha256,
        "trainable_mode": wrapped.vision_bridge.trainable_mode,
        "visual_lora_config": wrapped.vision_bridge.visual_lora_config(),
        "final_step": step,
        "best_eval_ce": best_eval_ce,
        "bridge_checkpoint": str(bridge_path),
        "best_bridge_checkpoint": str(best_bridge_path) if best_bridge_path.is_file() else None,
        "last_step": step_history[-1] if step_history else None,
        "last_eval": last_eval,
    }
    write_json_durable(out_dir / "summary.json", summary)
    return summary


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Vision Bridge alignment trainer (projector + visual-presence-gated LoRA; FP32 master, BF16 compute)."
    )
    p.add_argument("--train-manifest", type=str, default=None, help="JSONL training manifest path.")
    p.add_argument("--eval-manifest", type=str, default=None, help="JSONL held-out eval manifest path.")
    p.add_argument("--out-dir", type=str, required=True, help="Output directory for checkpoints and metrics.")
    p.add_argument("--vl-model-path", type=str, default=None, help="Local LFM3-VL-2B snapshot directory.")
    p.add_argument("--base-model-path", type=str, default=None, help="Local LFM3-1.7B base directory.")
    p.add_argument(
        "--target-checkpoint",
        type=str,
        default=None,
        help="Target Natlang checkpoint.pt (backbone_state), HF dir, or .safetensors to freeze and attach onto.",
    )
    p.add_argument(
        "--init-bridge-checkpoint",
        type=str,
        default=None,
        help="Optional existing vision-bridge.pt to initialize projector (and visual LoRA) weights from.",
    )
    p.add_argument(
        "--teacher-vl-model",
        type=str,
        default=None,
        help="Optional frozen unmodified LFM3-VL-2B path for online KL distillation.",
    )
    p.add_argument("--resume", action="store_true", help="Resume exact FP32 master + optimizer state from out-dir.")
    p.add_argument("--eval-only", action="store_true", help="Run visual + text-invariance eval without training.")
    p.add_argument(
        "--train-vision-top-layers",
        type=int,
        default=0,
        help="Opt-in: unfreeze top N vision encoder layers in FP32 (default 0 = frozen vision tower).",
    )
    p.add_argument(
        "--visual-lora-rank",
        type=int,
        default=32,
        help="Rank for visual-presence-gated LoRA on language backbone (default 32; 0 opts out to projector-only).",
    )
    p.add_argument(
        "--visual-lora-alpha",
        type=float,
        default=DEFAULT_VISUAL_LORA_ALPHA,
        help="LoRA scaling alpha for visual-presence-gated LoRA (default 64.0).",
    )
    p.add_argument(
        "--visual-lora-lr",
        type=float,
        default=None,
        help="Optional separate peak learning rate for visual-presence-gated LoRA parameters (default: same as --lr).",
    )
    p.add_argument(
        "--visual-lora-targets",
        type=str,
        default=",".join(DEFAULT_VISUAL_LORA_TARGETS),
        help="Comma-separated linear projection target names for visual-presence-gated LoRA.",
    )
    p.add_argument("--ce-weight", type=float, default=1.0)
    p.add_argument("--kl-weight", type=float, default=0.0)
    p.add_argument("--kl-temperature", type=float, default=1.0)
    p.add_argument("--kl-topk", type=int, default=64)
    p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--min-lr-ratio", type=float, default=0.1)
    p.add_argument("--weight-decay", type=float, default=0.01)
    p.add_argument("--warmup-steps", type=int, default=50)
    p.add_argument("--max-steps", type=int, default=1000)
    p.add_argument("--grad-accum", type=int, default=8)
    p.add_argument("--grad-clip", type=float, default=1.0)
    p.add_argument("--min-pixels", type=int, default=DEFAULT_MIN_PIXELS)
    p.add_argument("--max-pixels", type=int, default=512 * 512)
    p.add_argument("--max-seq-len", type=int, default=2048)
    p.add_argument("--eval-every", type=int, default=100)
    p.add_argument("--save-every", type=int, default=200)
    p.add_argument("--eval-max-examples", type=int, default=64)
    p.add_argument("--eval-gen-limit", type=int, default=32)
    p.add_argument("--max-new-tokens", type=int, default=48)
    p.add_argument("--no-eval-generate", action="store_true", help="Skip greedy generation during eval (CE only).")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--device", type=str, default="auto")
    p.add_argument("--no-bf16-autocast", action="store_true")
    return p


def main(argv: Sequence[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    cfg = AlignConfig(
        train_manifest=args.train_manifest,
        eval_manifest=args.eval_manifest,
        out_dir=args.out_dir,
        vl_model_path=args.vl_model_path,
        base_model_path=args.base_model_path,
        target_checkpoint=args.target_checkpoint,
        init_bridge_checkpoint=args.init_bridge_checkpoint,
        teacher_vl_model=args.teacher_vl_model,
        resume=args.resume,
        eval_only=args.eval_only,
        train_vision_top_layers=args.train_vision_top_layers,
        visual_lora_rank=args.visual_lora_rank,
        visual_lora_alpha=args.visual_lora_alpha,
        visual_lora_lr=args.visual_lora_lr,
        visual_lora_targets=parse_visual_lora_targets(args.visual_lora_targets),
        ce_weight=args.ce_weight,
        kl_weight=args.kl_weight,
        kl_temperature=args.kl_temperature,
        kl_topk=args.kl_topk,
        lr=args.lr,
        min_lr_ratio=args.min_lr_ratio,
        weight_decay=args.weight_decay,
        warmup_steps=args.warmup_steps,
        max_steps=args.max_steps,
        grad_accum=args.grad_accum,
        grad_clip=args.grad_clip,
        min_pixels=args.min_pixels,
        max_pixels=args.max_pixels,
        max_seq_len=args.max_seq_len,
        eval_every=args.eval_every,
        save_every=args.save_every,
        eval_max_examples=args.eval_max_examples,
        eval_gen_limit=args.eval_gen_limit,
        max_new_tokens=args.max_new_tokens,
        eval_generate=not args.no_eval_generate,
        seed=args.seed,
        device=args.device,
        no_bf16_autocast=args.no_bf16_autocast,
    )
    result = run_projector_alignment(cfg)
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
