"""End-to-end differentiable Inkling (Tinker GPUs) -> LFM3 / KB Neuralese steering via ``forward_backward_custom``.

Architecture:
  1. At a parent-to-child call boundary (or hard reasoning site), 26B ``Inkling-2-Mini`` running on Tinker's GPUs
     evaluates ``M`` compact steering slot positions and returns per-slot ``logprobs`` over ``K`` codebook tokens
     (shape ``[M, K]`` inside Tinker's ``[seq_len, K]`` multi-target ``forward_backward_custom`` callback).
  2. Locally on our machine (DGX), ``SteeringCodebook`` maps those ``K`` logprobs to continuous, unit-RMS-normalized
     LFM3 Neuralese / KB latent vectors ``z = rms_normalize_slots(softmax(logprobs / tau) @ Codebook)`` of shape
     ``[M, d_lfm]`` (with optional Gaussian bottleneck noise and KL-to-uniform regularization).
  3. Local ``LFM3-1.7B`` (or ``CompiledSiteHead``) computes action-only loss conditioned on ``z`` (plus a
     detached shuffled-``z`` ablation check so we measure true reliance on Inkling's steering).
  4. ``loss.backward()`` updates the local ``SteeringCodebook`` (and optional LFM3 reader/LoRA) AND hands
     ``weights = -d(loss)/d(logprobs)`` back to Tinker, which backpropagates exact gradients through 26B
     ``Inkling-2-Mini``'s LoRA weights on Tinker's GPUs.
  5. Winning ``z`` vectors (where ``ablation_gain > 0``) can be banked directly into ``LFM3``'s offline Knowledge Base
     or distilled into ``LFM3``'s own Neuralese producer.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
import math
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import torch
import torch.nn as nn
import torch.nn.functional as F

from natlang_neuralese.compiler.variational_kb import rms_normalize_slots

DEFAULT_SLOT_ROLES: tuple[str, ...] = ('condition', 'evidence', 'invariant', 'next_action')


@dataclass(frozen=True)
class SteeringConfig:
    """Configuration for the soft-codebook Inkling -> LFM3 Neuralese steering bottleneck."""

    num_slots: int = 4
    codebook_size: int = 16  # Tinker dense 2D target_tokens limit is <= 20 per position
    d_lfm: int = 2048
    key_dim: int = 128
    temperature: float = 1.0
    kl_uniform_weight: float = 2e-4
    kl_mode: str = 'batch_marginal'  # 'batch_marginal': KL(mean_batch(p) || U); 'per_slot': legacy mean KL(p_i || U)
    noise_std: float = 0.0
    unit_rms: bool = True
    ablation_check: bool = True

    def __post_init__(self) -> None:
        if self.num_slots < 1:
            raise ValueError(f'num_slots must be >= 1, got {self.num_slots}')
        if self.codebook_size < 2:
            raise ValueError(f'codebook_size must be >= 2, got {self.codebook_size}')
        if self.d_lfm < 1:
            raise ValueError(f'd_lfm must be >= 1, got {self.d_lfm}')
        if self.key_dim < 0:
            raise ValueError(f'key_dim must be >= 0, got {self.key_dim}')
        if self.temperature <= 0.0 or not math.isfinite(self.temperature):
            raise ValueError(f'temperature must be positive and finite, got {self.temperature}')
        if self.kl_uniform_weight < 0.0 or not math.isfinite(self.kl_uniform_weight):
            raise ValueError(f'kl_uniform_weight must be >= 0 and finite, got {self.kl_uniform_weight}')
        if self.kl_mode not in ('batch_marginal', 'per_slot'):
            raise ValueError(f"kl_mode must be 'batch_marginal' or 'per_slot', got {self.kl_mode!r}")
        if self.noise_std < 0.0 or not math.isfinite(self.noise_std):
            raise ValueError(f'noise_std must be >= 0 and finite, got {self.noise_std}')


class SteeringCodebook(nn.Module):
    """Differentiable mapping from Tinker ``[M, K]`` codebook logprobs into ``[M, d_lfm]`` LFM3 latent slots."""

    def __init__(self, cfg: SteeringConfig, *, init_vectors: torch.Tensor | None = None) -> None:
        super().__init__()
        self.cfg = cfg
        if init_vectors is not None:
            w = init_vectors.detach().clone().to(dtype=torch.float32)
            if tuple(w.shape) != (cfg.codebook_size, cfg.d_lfm):
                raise ValueError(
                    f'init_vectors shape {tuple(w.shape)} != expected ({cfg.codebook_size}, {cfg.d_lfm})'
                )
        else:
            # Unit-RMS Gaussian init so initial soft combinations match SeedKnowledgeBase / CompiledSiteHead scale.
            w = torch.randn(cfg.codebook_size, cfg.d_lfm, dtype=torch.float32)
            w = rms_normalize_slots(w)
        self.weight = nn.Parameter(w)
        if int(cfg.key_dim) > 0:
            kw = F.normalize(torch.randn(cfg.codebook_size, int(cfg.key_dim), dtype=torch.float32), dim=-1)
            self.key_weight: nn.Parameter | None = nn.Parameter(kw)
        else:
            self.key_weight = None

    def encode_key(self, probs: torch.Tensor) -> torch.Tensor | None:
        """Emit a normalized ``[key_dim]`` retrieval key from slot codebook probabilities ``[M, K]``."""
        if self.key_weight is None:
            return None
        kw = self.key_weight.to(device=probs.device, dtype=torch.float32)
        pooled_p = probs.float().mean(dim=0)  # [K]
        return F.normalize(pooled_p @ kw, dim=-1)

    def forward(
        self,
        slot_logprobs: torch.Tensor,
        *,
        training: bool | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """Map ``slot_logprobs [M, K]`` -> ``(z_slots [M, d_lfm], probs [M, K], kl_uniform scalar)``."""
        if slot_logprobs.ndim != 2:
            raise ValueError(f'slot_logprobs must have shape [M, K], got {tuple(slot_logprobs.shape)}')
        if slot_logprobs.shape[1] != self.cfg.codebook_size:
            raise ValueError(
                f'slot_logprobs K={slot_logprobs.shape[1]} != codebook_size {self.cfg.codebook_size}'
            )
        is_train = self.training if training is None else bool(training)
        # Re-normalize over the K codebook tokens (Tinker returns full-vocab logprobs for each of the K tokens).
        scaled = slot_logprobs.float() / float(self.cfg.temperature)
        log_p = F.log_softmax(scaled, dim=-1)
        probs = log_p.exp()
        # KL(p || Uniform(K)) = sum_k p_k (log p_k + log K), mean over slots.
        log_k = math.log(float(self.cfg.codebook_size))
        kl_uniform = (probs * (log_p + log_k)).sum(dim=-1).mean()

        z = probs @ self.weight.to(device=probs.device, dtype=probs.dtype)
        if self.cfg.unit_rms:
            z = rms_normalize_slots(z)
        if is_train and self.cfg.noise_std > 0.0:
            z = z + float(self.cfg.noise_std) * torch.randn_like(z)
        return z, probs, kl_uniform


def select_codebook_token_ids(
    tokenizer: Any,
    codebook_size: int,
    *,
    candidates: Sequence[str] | None = None,
) -> tuple[list[str], list[int]]:
    """Select ``codebook_size`` distinct single-token ASCII label codes for Tinker ``target_tokens [L, K]``."""
    if codebook_size < 2:
        raise ValueError(f'codebook_size must be >= 2, got {codebook_size}')
    if candidates is None:
        letters = [chr(ord('A') + i) for i in range(26)]
        pool = letters + [a + b for a in letters for b in letters]
    else:
        pool = list(candidates)

    codes: list[str] = []
    tids: list[int] = []
    seen: set[int] = set()
    for code in pool:
        if hasattr(tokenizer, 'encode_ordinary'):
            ids = [int(t) for t in tokenizer.encode_ordinary(code)]
        elif hasattr(tokenizer, 'encode'):
            try:
                ids = [int(t) for t in tokenizer.encode(code, add_special_tokens=False)]
            except TypeError:
                ids = [int(t) for t in tokenizer.encode(code)]
        else:
            ids = [ord(ch) for ch in code]
        if len(ids) == 1 and ids[0] not in seen:
            seen.add(ids[0])
            codes.append(code)
            tids.append(ids[0])
            if len(tids) >= codebook_size:
                break
    if len(tids) < codebook_size:
        raise ValueError(f'Tokenizer yielded only {len(tids)} unique single-token codes; need {codebook_size}')
    return codes, tids


def compute_batch_marginal_kl(
    probs_batch: Sequence[torch.Tensor] | torch.Tensor,
    *,
    device: torch.device | str | None = None,
) -> torch.Tensor:
    """Batch-level marginal load-balancing regularizer ``KL(mean_batch_and_slots(p) || Uniform(K))``.

    Encourages full codebook utilization across a batch WITHOUT penalizing sharp, decisive per-slot predictions:
    a batch of sharp one-hot slots using distinct codes uniformly across the batch has ``~0`` batch-marginal KL,
    whereas a collapsed batch that routes every slot to a single code incurs ``~log(K)``.

    When ``batch_size < 2`` (a single example), returns ``0.0`` so single-item batches never crash and decisive
    single-example specialization is not conflated with global codebook collapse.
    """
    if torch.is_tensor(probs_batch):
        items = [probs_batch[i] for i in range(int(probs_batch.shape[0]))]
    else:
        items = list(probs_batch)
    if len(items) < 2:
        ref_dev = device if device is not None else (items[0].device if items else 'cpu')
        return torch.zeros((), dtype=torch.float32, device=ref_dev)
    all_p = torch.cat([p.float().reshape(-1, p.shape[-1]) for p in items], dim=0)
    k = int(all_p.shape[-1])
    p_bar = all_p.mean(dim=0)
    log_k = math.log(float(k))
    return (p_bar * (p_bar.clamp_min(1e-12).log() + log_k)).sum()


def format_steering_prompt(
    context: str,
    *,
    consumer_question: str | None = None,
    slot_roles: Sequence[str] = DEFAULT_SLOT_ROLES,
) -> str:
    """Format a role-tagged steering prompt exposing the consumer question and explicit slot roles."""
    parts: list[str] = [str(context).rstrip()]
    if consumer_question is not None and str(consumer_question).strip():
        parts.append(f'Consumer question:\n{str(consumer_question).strip()}')
    roles = [str(r).strip() for r in slot_roles if str(r).strip()]
    if roles:
        role_lines = '\n'.join(f'  slot_{idx} ({role})' for idx, role in enumerate(roles))
        parts.append(f'Emit {len(roles)} steering slot codes for:\n{role_lines}')
    return '\n\n'.join(p for p in parts if p)


def build_steering_datum(
    prompt_ids: Sequence[int],
    codebook_token_ids: Sequence[int],
    *,
    num_slots: int = 4,
    slot_anchor_token_id: int | None = None,
    slot_anchor_token_ids: Sequence[int] | None = None,
    extra_loss_inputs: Mapping[str, Any] | None = None,
    tinker_mod: Any | None = None,
) -> tuple[Any, list[int]]:
    """Build a Tinker ``Datum`` whose last ``num_slots`` positions query ``K`` codebook token logprobs.

    At each steering slot position ``p``, ``target_tokens[p, :] = codebook_token_ids`` so Tinker's
    ``forward_backward_custom`` returns differentiable ``logprobs[p, :K]``. Non-slot positions hold dummy target IDs
    whose gradients stay exactly zero.

    When ``slot_anchor_token_ids`` is provided:
      - ``len == num_slots``: appends all ``num_slots`` distinct role anchor tokens after ``prompt_ids`` so each slot
        ``s`` is directly predicted from its own anchor token at position ``len(prompt_ids) + s``.
      - ``len == num_slots - 1`` (for ``num_slots > 1``): appends ``num_slots - 1`` distinct anchors after
        ``prompt_ids`` so slot 0 is predicted at ``len(prompt_ids) - 1`` and slot ``s >= 1`` at
        ``len(prompt_ids) - 1 + s``.
    When omitted, preserves exact backward-compatible ``[slot_anchor_token_id] * (num_slots - 1)`` behavior.
    """
    if not prompt_ids:
        raise ValueError('prompt_ids must be non-empty')
    if num_slots < 1:
        raise ValueError(f'num_slots must be >= 1, got {num_slots}')
    k = len(codebook_token_ids)
    if k < 2:
        raise ValueError(f'codebook_token_ids must have len >= 2, got {k}')

    anchor = int(codebook_token_ids[0]) if slot_anchor_token_id is None else int(slot_anchor_token_id)
    base_ids = [int(t) for t in prompt_ids]
    if slot_anchor_token_ids is not None:
        anchors = [int(t) for t in slot_anchor_token_ids]
        if len(anchors) == int(num_slots):
            input_ids = base_ids + anchors
            slot_positions = [len(base_ids) + s for s in range(int(num_slots))]
        elif int(num_slots) > 1 and len(anchors) == int(num_slots) - 1:
            input_ids = base_ids + anchors
            slot_positions = [len(base_ids) - 1 + s for s in range(int(num_slots))]
        else:
            raise ValueError(
                f'slot_anchor_token_ids must have len {int(num_slots)}'
                + (f' or {int(num_slots) - 1}' if int(num_slots) > 1 else '')
                + f', got {len(anchors)}'
            )
    else:
        # Input sequence: prompt_ids + [anchor] * (num_slots - 1), so len == len(prompt_ids) + num_slots - 1.
        # Position len(prompt_ids)-1 predicts slot 0; len(prompt_ids) predicts slot 1; ... up to slot num_slots-1.
        input_ids = base_ids + [anchor] * (int(num_slots) - 1)
        slot_positions = [len(base_ids) - 1 + s for s in range(int(num_slots))]
    seq_len = len(input_ids)

    # Build [seq_len, K] target_tokens tensor.
    target_tokens = torch.full((seq_len, k), anchor, dtype=torch.long)
    cb_row = torch.tensor([int(t) for t in codebook_token_ids], dtype=torch.long)
    for pos in slot_positions:
        target_tokens[pos] = cb_row

    if tinker_mod is None:
        import tinker as tinker_mod

    loss_fn_inputs: dict[str, Any] = {
        'target_tokens': tinker_mod.TensorData.from_torch(target_tokens),
        'slot_positions': tinker_mod.TensorData.from_torch(torch.tensor(slot_positions, dtype=torch.long)),
    }
    if extra_loss_inputs:
        for key, val in extra_loss_inputs.items():
            loss_fn_inputs[key] = val

    datum = tinker_mod.Datum(
        model_input=tinker_mod.ModelInput.from_ints(input_ids),
        loss_fn_inputs=loss_fn_inputs,
    )
    return datum, slot_positions


def make_tinker_steering_loss_fn(
    codebook: SteeringCodebook,
    student_loss_fn: Callable[[int, torch.Tensor], torch.Tensor],
    *,
    device: str | torch.device = 'cpu',
    on_bank_batch: Callable[[list[dict[str, Any]]], None] | None = None,
    target_keys: torch.Tensor | Sequence[torch.Tensor] | None = None,
    key_loss_weight: float = 0.1,
    key_nce_temperature: float = 0.1,
) -> Callable[[Sequence[Any], Sequence[torch.Tensor]], tuple[torch.Tensor, dict[str, float]]]:
    """Create the client-side ``custom_loss(data, logprobs_list)`` callback for ``TrainingClient.forward_backward_custom``.

    Args:
        codebook: Local trainable ``SteeringCodebook`` (lives on ``device``).
        student_loss_fn: Callable ``(batch_idx, z_slots [M, d_lfm]) -> scalar_loss`` evaluating local
            ``LFM3-1.7B`` / ``CompiledSiteHead`` action-only loss conditioned on Inkling's continuous ``z_slots``.
        device: Local PyTorch device for ``codebook`` and ``student_loss_fn``.
        on_bank_batch: Optional hook receiving detached ``{'batch_idx', 'z_slots', 'probs', 'loss', 'ablation_gain'}``
            records for banking winning Inkling steering vectors into the offline Knowledge Base.
        target_keys: Optional ``[B, key_dim]`` (or sequence of ``[key_dim]``) normalized query keys from the live KB
            ``query_Q`` / writer for each row's consumer query text. When supplied with ``key_loss_weight > 0``, adds
            a differentiable cosine + in-batch InfoNCE retrieval key loss so both ``codebook.key_weight`` and Inkling's
            codebook distribution align with the live KB query space, and marks banked records ``key_trained=True``.
        key_loss_weight: Weight on the retrieval key alignment loss (default ``0.1``; ``0.0`` opts out).
        key_nce_temperature: Temperature for in-batch InfoNCE key alignment loss (default ``0.1``).
    """
    dev = torch.device(device)
    kw_weight = float(key_loss_weight)
    if not math.isfinite(kw_weight) or kw_weight < 0.0:
        raise ValueError(f'key_loss_weight must be >= 0 and finite, got {key_loss_weight}')
    nce_temp = float(key_nce_temperature)
    if not math.isfinite(nce_temp) or nce_temp <= 0.0:
        raise ValueError(f'key_nce_temperature must be > 0 and finite, got {key_nce_temperature}')

    tgt_keys_t: torch.Tensor | None = None
    if target_keys is not None:
        if torch.is_tensor(target_keys):
            tgt_keys_t = target_keys.detach().to(device=dev, dtype=torch.float32)
        else:
            tgt_keys_t = torch.stack(
                [torch.as_tensor(k, dtype=torch.float32, device=dev).reshape(-1) for k in target_keys],
                dim=0,
            )
        if tgt_keys_t.ndim != 2:
            raise ValueError(f'target_keys must have shape [B, key_dim], got {tuple(tgt_keys_t.shape)}')
        if codebook.key_weight is not None and int(tgt_keys_t.shape[1]) != int(codebook.cfg.key_dim):
            raise ValueError(
                f'target_keys key_dim={int(tgt_keys_t.shape[1])} != codebook key_dim={int(codebook.cfg.key_dim)}'
            )
        tgt_keys_t = F.normalize(tgt_keys_t, dim=-1)

    def _custom_loss(
        data: Sequence[Any],
        logprobs_list: Sequence[torch.Tensor],
    ) -> tuple[torch.Tensor, dict[str, float]]:
        if len(data) != len(logprobs_list):
            raise ValueError(f'data len {len(data)} != logprobs_list len {len(logprobs_list)}')
        if not data:
            raise ValueError('empty batch in steering custom_loss')
        if tgt_keys_t is not None and int(tgt_keys_t.shape[0]) != len(data):
            raise ValueError(f'target_keys batch len {int(tgt_keys_t.shape[0])} != data len {len(data)}')

        z_list: list[torch.Tensor] = []
        probs_list: list[torch.Tensor] = []
        kl_terms: list[torch.Tensor] = []
        student_losses: list[torch.Tensor] = []

        for idx, (datum, lp_tensor) in enumerate(zip(data, logprobs_list, strict=True)):
            pos_td = datum.loss_fn_inputs['slot_positions']
            pos_ids = pos_td.to_torch().long() if hasattr(pos_td, 'to_torch') else torch.as_tensor(pos_td, dtype=torch.long)
            if lp_tensor.ndim != 2:
                raise ValueError(f'Expected 2D [seq_len, K] logprobs from Tinker, got shape {tuple(lp_tensor.shape)}')
            # Preserve exact autograd graph from lp_tensor -> slot_lp -> z -> student_loss.
            slot_lp = lp_tensor.index_select(0, pos_ids.to(lp_tensor.device)).to(dev)
            z_slots, probs, kl_u = codebook(slot_lp)
            s_loss = student_loss_fn(idx, z_slots)
            z_list.append(z_slots)
            probs_list.append(probs)
            kl_terms.append(kl_u)
            student_losses.append(s_loss)

        mean_student = torch.stack(student_losses).mean()
        per_slot_kl = torch.stack(kl_terms).mean()
        batch_marginal_kl = compute_batch_marginal_kl(probs_list, device=dev)
        kl_mode = str(getattr(codebook.cfg, 'kl_mode', 'batch_marginal'))
        active_kl = batch_marginal_kl if kl_mode == 'batch_marginal' else per_slot_kl
        total_loss = mean_student + float(codebook.cfg.kl_uniform_weight) * active_kl

        # Live differentiable retrieval key alignment (trains BOTH codebook.key_weight and Inkling's probs).
        key_trained = False
        key_cos_val: float | None = None
        key_nce_val: float | None = None
        pred_keys: torch.Tensor | None = None
        if tgt_keys_t is not None and codebook.key_weight is not None and kw_weight > 0.0:
            encoded_keys = [codebook.encode_key(p) for p in probs_list]
            pred_keys = torch.stack([k for k in encoded_keys if k is not None], dim=0)
            cos_sim = (pred_keys * tgt_keys_t).sum(dim=-1)
            cos_loss = (1.0 - cos_sim).mean()
            if len(data) >= 2:
                sim_mat = (pred_keys @ tgt_keys_t.T) / nce_temp
                labels = torch.arange(len(data), device=dev, dtype=torch.long)
                nce_loss = 0.5 * (F.cross_entropy(sim_mat, labels) + F.cross_entropy(sim_mat.T, labels))
            else:
                nce_loss = torch.zeros((), device=dev, dtype=torch.float32)
            total_loss = total_loss + kw_weight * (cos_loss + nce_loss)
            key_trained = True
            key_cos_val = float(cos_sim.detach().mean().item())
            key_nce_val = float(nce_loss.detach().item())

        # Detached shuffled-z ablation check (verifies LFM3 truly relies on Inkling's z rather than ignoring it).
        ablation_gains: list[float] = []
        if codebook.cfg.ablation_check and len(z_list) >= 2:
            with torch.no_grad():
                n = len(z_list)
                for idx in range(n):
                    donor = (idx + 1) % n
                    shuf_loss = float(student_loss_fn(idx, z_list[donor].detach()).item())
                    real_loss = float(student_losses[idx].detach().item())
                    ablation_gains.append(shuf_loss - real_loss)

        mean_entropy = float(
            torch.stack([-(p.detach() * p.detach().clamp_min(1e-12).log()).sum(dim=-1).mean() for p in probs_list])
            .mean()
            .item()
        )
        metrics: dict[str, float] = {
            'steering_student_loss': float(mean_student.detach().item()),
            'steering_kl_uniform': float(active_kl.detach().item()),
            'steering_kl_batch_marginal': float(batch_marginal_kl.detach().item()),
            'steering_kl_per_slot': float(per_slot_kl.detach().item()),
            'steering_code_entropy': mean_entropy,
            'steering_ablation_gain': (sum(ablation_gains) / len(ablation_gains)) if ablation_gains else 0.0,
        }
        if key_cos_val is not None and key_nce_val is not None:
            metrics['steering_key_cosine'] = key_cos_val
            metrics['steering_key_nce'] = key_nce_val

        if on_bank_batch is not None:
            records = []
            for idx in range(len(z_list)):
                if pred_keys is not None:
                    key_vec: torch.Tensor | None = pred_keys[idx].detach()
                else:
                    key_vec = codebook.encode_key(probs_list[idx].detach())
                rec_item: dict[str, Any] = {
                    'batch_idx': idx,
                    'z_slots': z_list[idx].detach().cpu(),
                    'probs': probs_list[idx].detach().cpu(),
                    'loss': float(student_losses[idx].detach().item()),
                    'ablation_gain': ablation_gains[idx] if idx < len(ablation_gains) else 0.0,
                    'key_trained': bool(key_trained),
                }
                if key_vec is not None:
                    rec_item['key'] = key_vec.detach().cpu()
                records.append(rec_item)
            on_bank_batch(records)

        return total_loss, metrics

    return _custom_loss


make_steering_loss_fn = make_tinker_steering_loss_fn


def bank_steering_vectors(
    records: Sequence[Mapping[str, Any]],
    out_path: str | os.PathLike[str],
    *,
    min_ablation_gain: float = 0.0,
) -> int:
    """Append winning detached Inkling steering vectors ``(z_slots, key)`` to a JSONL bank for offline KB / LFM3."""
    path = Path(out_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    with path.open('a', encoding='utf-8') as fh:
        for rec in records:
            gain = float(rec.get('ablation_gain', 0.0))
            if gain < float(min_ablation_gain):
                continue
            z = rec['z_slots']
            z_list = z.detach().cpu().float().tolist() if torch.is_tensor(z) else z
            payload: dict[str, Any] = {
                'task_id': rec.get('task_id'),
                'scope': rec.get('scope', 'agentic'),
                'loss': float(rec.get('loss', 0.0)),
                'ablation_gain': gain,
                'z_slots': z_list,
            }
            if rec.get('key') is not None:
                k = rec['key']
                payload['key'] = k.detach().cpu().float().tolist() if torch.is_tensor(k) else k
                payload['key_trained'] = bool(rec.get('key_trained', False))
            elif 'key_trained' in rec:
                payload['key_trained'] = bool(rec['key_trained'])
            if rec.get('text'):
                payload['text'] = str(rec['text'])
            fh.write(json.dumps(payload, sort_keys=True) + '\n')
            written += 1
    return written
