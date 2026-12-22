#!/usr/bin/env python3
"""Experiment 0 (plans/neuralese/APPROACH_REVIEW_20261111.md section 4): a plain FP32-master AdamW SFT of a native
LFM3 checkpoint's backbone on per-call rows lowered from verified-successful student episodes
(`lower_rollout_turns.py`), written back as a native checkpoint the existing actor serves.

The native backbone state is a plain HF state dict, so the loop is the vendored HF LFM3 (`third_party/lfm3`) in FP32
with bf16 autocast, assistant (sampled output) tokens only carrying loss. The Neuralese interface (marker rows, token
override rows, producer adapter) is frozen and copied unchanged: the 6 sparse embedding rows are merged into the
embedding for the forward (as `export/native_hf.merged_state` does) and their gradient is masked.

A call's prompt extends the previous call's (prompt + sampled output) of the same invocation in most cases, so such a
chain is one sequence whose sampled segments are all supervised: equal to per-call rows (causal), 10x cheaper.

    exp0_sft.py parity --turns T.pkl --checkpoint C --base B           # HF forward vs the actor's recorded logprobs
    exp0_sft.py train  --turns T.pkl --checkpoint C --base B --out-dir D
    exp0_sft.py bench  --turns T.pkl --checkpoint C --base B           # stock vs fast fwd+bwd on fixed chains: loss, grads, tok/s
    exp0_sft.py train  --chains S.pkl [--val-chains V.pkl] ...          # prebuilt sequences (SFT v2: lower_sft_sources.py select)

A prebuilt chain's segments may carry per-token loss weights (`row['weight']`, e.g. the own-output objective's reasoning
share); the step loss is then the weighted mean over its targets. Each `--val-chains` set reports its weighted loss every
`--val-every` steps and at the end (the run's held-out training curve).

A chain with a ``decision`` (a decision readout row with its option set, `sft_sources build`) trains the readout's
option-normalized log score (`decision_backward`, one target unit of loss mass per decision);
`--no-decision-objective` trains it as the token CE of the chosen reply instead. A reasoned readout's decision (its
options scored after the student's own sampled reasoning, `reasoning_span`) also trains that reasoning as token CE, one
unit of loss mass per token (`--no-decision-reasoning`: the choice only, still conditioned on the reasoning).

Speed (GB10, 11k-token sequences): the stock HF modelling code runs at about 1.9k fwd+bwd tokens/s because half of the GPU
time is unfused elementwise work and a fifth dense sliding-window attention; `lfm3_fast_train` (compiled per-kind layers,
varlen flash attention with the sliding window, shifted-add conv, fused linear NLL) plus partial activation checkpointing
sized to `--activation-gb` runs about 3x faster with the same BF16 arithmetic (`--stock-model` opts out). A step's chains
are packed into rows up to the length the activation budget holds unrecomputed (`--pack-tokens`).
"""
from __future__ import annotations

import argparse
import collections
import json
import math
import os
import pickle
import random
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from torch.utils.checkpoint import checkpoint as torch_checkpoint

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'training/neuralese'))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from natlang_neuralese.devices import (
    autocast_context,
    peak_memory_allocated_gib,
    reset_peak_memory_stats,
    resolve_device,
    synchronize_device,
)
from natlang_neuralese.train import lfm3_fast as lfm3_fast_train
from natlang_neuralese.train.learner_state import (
    export_merged_checkpoint,
    load_learner_state,
    save_learner_state,
)
from natlang_neuralese.train.lfm3_learner import (
    DEFAULT_SFT_LR,
    AdapterSpec,
    Lfm3Learner,
    OOMRetryPlan,
    load_base_model,
    run_step_with_oom_retry,
)
# One implementation for every learner (grpo, exp0_sft, program tune).
from natlang_neuralese.train.reply_format import SECOND_CLOSE_STOPS, second_close_mask
from natlang_neuralese.distill.tinker_topk import (
    DEFAULT_KL_MODE as TINKER_TOPK_DEFAULT_MODE,
    DEFAULT_KL_TEMP as TINKER_TOPK_DEFAULT_TEMP,
    DEFAULT_KL_WEIGHT as TINKER_TOPK_DEFAULT_KL_WEIGHT,
    VALID_KL_MODES as TINKER_TOPK_VALID_MODES,
    chunked_sparse_topk_loss,
    collate_chain_batch_topk,
    load_topk_sidecar,
    token_ids_sha256,
    unpack_aligned_topk,
)

MAX_LEN = 32000


def row_decisions(row):
    """A row's decisions: its joint ``decision``, or the field steps ``decisions`` of a field-mode readout
    (``sft_sources.render_decision``); [] for a plain row."""
    if row.get('decision') is not None:
        return [row['decision']]
    return list(row.get('decisions') or ())


def decision_passthrough_enabled(passthrough=None):
    """Whether SFT decision chains preserve and pass through imported Neuralese state & producer documents
    (default: on; ``NATLANG_SFT_DECISION_PASSTHROUGH=0`` or ``passthrough=False`` opts out)."""
    if passthrough is not None:
        return bool(passthrough)
    return os.environ.get('NATLANG_SFT_DECISION_PASSTHROUGH', '1') != '0'


def _chain_sources(obj):
    """Return merged producer document map from ``obj['sources']`` and/or ``obj['producer_docs']``."""
    sources = dict(obj.get('sources') or {})
    producer_docs = obj.get('producer_docs')
    if isinstance(producer_docs, dict):
        for key, value in producer_docs.items():
            sources.setdefault(key, value)
    return sources


def chains_of(episodes, max_len=MAX_LEN):
    """Sequences: [{'ids': int32[], 'segs': [(start, length, row)], 'imports': [(start, key)], 'sources': {key:
    producer document}, 'task', 'round'}]; calls of one invocation whose prompt extends the previous call's full text,
    with the same imported native state at the same positions (``row['imports']``), share a sequence. ``sources``: the
    pass-through producer documents of the imports (``lower_rollout_turns.write_sources``)."""
    chains = []
    preserve_decision_passthrough = decision_passthrough_enabled()
    for episode in episodes:
        ep_on_policy = bool(episode.get('on_policy_only', False))
        by_invocation = collections.defaultdict(list)
        for row in episode['rows']:
            if ep_on_policy and 'on_policy_only' not in row:
                row = {**row, 'on_policy_only': True}
            by_invocation[row['invocation']].append(row)
        for rows in by_invocation.values():
            rows.sort(key=lambda row: row['index'])
            current = None
            for row in rows:
                ids, sample = row['prompt'], row['sample']
                imports = [tuple(i) for i in row.get('imports') or ()]
                sources = _chain_sources(row)
                decisions = row_decisions(row)
                if decisions:
                    # a decision readout is one choice over its option set: a chain of its own (``decision_backward``);
                    # a field-mode readout is one choice per field step, each its own chain on the same prompt
                    if current is not None:
                        chains.append(current)
                    current = None
                    dec_imports = list(imports) if preserve_decision_passthrough else []
                    dec_sources = dict(sources) if preserve_decision_passthrough else {}
                    for step, decision in enumerate(decisions):
                        chain = {'ids': np.concatenate([ids, sample]), 'segs': [(len(ids), len(sample), row)],
                                 'imports': list(dec_imports), 'sources': dict(dec_sources),
                                 'task': episode['task_id'], 'round': episode['round'], 'decision': decision,
                                 **({'decision_step': step} if step else {})}
                        if preserve_decision_passthrough and isinstance(row.get('producer_docs'), dict) and row['producer_docs']:
                            chain['producer_docs'] = dict(row['producer_docs'])
                        chains.append(chain)
                    continue
                if len(ids) + len(sample) > max_len:
                    if current is not None:
                        chains.append(current)
                    current = None
                    continue
                if current is not None:
                    full = current['ids']
                    if (len(ids) >= len(full) and np.array_equal(ids[:len(full)], full)
                            and [i for i in imports if i[0] < len(full)] == current['imports']):
                        current['ids'] = np.concatenate([ids, sample])
                        current['segs'].append((len(ids), len(sample), row))
                        current['imports'] = imports
                        current['sources'].update(sources)
                        continue
                    chains.append(current)
                current = {'ids': np.concatenate([ids, sample]), 'segs': [(len(ids), len(sample), row)],
                           'imports': imports, 'sources': dict(sources),
                           'task': episode['task_id'], 'round': episode['round']}
            if current is not None:
                chains.append(current)
    return chains


def load_model(checkpoint, base, device='cuda', dtype=torch.bfloat16):
    """Load an HF LFM3 backbone from a native checkpoint via the shared learner core."""
    model, state, special, _markers, _overrides = load_base_model(checkpoint, base, device=device, dtype=dtype)
    return model, state, special


def hidden(model, ids, imports=None):
    """Final hidden states (T, D) through the stock HF modules. ``imports`` (``lfm3_fast_train.import_tensors``): at those
    rows each attention layer's normed pre-RoPE keys and values and each conv layer's B*x are the imported state (hooks
    on ``k_norm``/``v_proj`` and on ``in_proj``, where B = 1 and x = the state, as the SGLang fork splices it)."""
    if imports is None:
        return model.model(input_ids=ids[None], use_cache=False).last_hidden_state[0]
    if torch.is_grad_enabled() and getattr(model, 'is_gradient_checkpointing', False):
        raise ValueError('stock-path imports are hooks removed after the forward: no layer recompute (use lfm3_fast_train)')
    rows, handles = imports['rows'], []

    def put(value, last):
        def hook(module, args, output):
            output = output.clone()
            output[0, rows] = value(output).to(output.dtype) if callable(value) else value.reshape(len(rows), *last).to(output.dtype)
            return output
        return hook
    try:
        for layer, state in zip(model.model.layers, imports['layers']):
            if layer.is_attention_layer:
                k, v = state
                handles.append(layer.self_attn.k_norm.register_forward_hook(put(k, k.shape[1:])))
                handles.append(layer.self_attn.v_proj.register_forward_hook(put(v, (v[0].numel(),))))
            else:
                (bx,) = state
                width = bx.shape[-1]
                ones = torch.ones_like(bx)
                handles.append(layer.conv.in_proj.register_forward_hook(
                    put(lambda output, bx=bx, ones=ones: torch.cat([ones, output[0, rows, width:2 * width], bx], -1), None)))
        return model.model(input_ids=ids[None], use_cache=False).last_hidden_state[0]
    finally:
        for handle in handles:
            handle.remove()


# the activation budget's arithmetic (one implementation, shared with the prefix tree)
ACTIVATION_BYTES_PER_TOKEN_LAYER = lfm3_fast_train.ACTIVATION_BYTES_PER_TOKEN_LAYER
resident_tokens = lfm3_fast_train.resident_tokens
set_checkpointing = lfm3_fast_train.set_checkpointing


def _nll(weight, h, target, allowed=None):
    logits = F.linear(h, weight).float()
    if allowed is not None:
        logits = logits.masked_fill(~allowed, float('-inf'))
    return F.cross_entropy(logits, target, reduction='none')


def token_nll(model, h, positions, targets, chunk=2048, *, trainable_rows=None, mask=None, inv_pos=None):
    """NLL (fp32) of ``targets`` predicted from hidden rows ``positions`` (fused chunked linear NLL; ``mask``: the
    sampling-law masks of those rows, ``law_mask``)."""
    rows = getattr(model, '_lfm3_trainable_rows', None) if trainable_rows is None else trainable_rows
    if getattr(model, '_lfm3_fast', None) is not None:
        return lfm3_fast_train.linear_nll(
            lfm3_fast_train.gather_rows(h, positions, inv_pos), model.lm_head.weight, targets,
            trainable_rows=rows, mask=mask,
        )
    out = []
    weight = model.lm_head.weight
    for start in range(0, len(positions), chunk):
        h_rows = h.index_select(0, positions[start:start + chunk])
        target = targets[start:start + chunk]
        allowed = (mask.allowed_rows(start, start + len(target), weight.shape[0], h.device)
                   if mask is not None and len(mask) else None)
        if torch.is_grad_enabled():
            out.append(torch_checkpoint(_nll, weight, h_rows, target, allowed, use_reentrant=False))
        else:
            out.append(_nll(weight, h_rows, target, allowed))
    return torch.cat(out)


def token_nll_nucleus(model, h, positions, targets, top_p, *, trainable_rows=None, mask=None, inv_pos=None):
    """(nll, nll under each row's own top-p nucleus, target outside the nucleus) of ``targets`` at hidden rows
    ``positions`` (`lfm3_fast.linear_nll_nucleus`; prepared models only)."""
    if getattr(model, '_lfm3_fast', None) is None:
        raise ValueError('the nucleus NLL needs a lfm3_fast.prepare()d model')
    rows = getattr(model, '_lfm3_trainable_rows', None) if trainable_rows is None else trainable_rows
    return lfm3_fast_train.linear_nll_nucleus(
        lfm3_fast_train.gather_rows(h, positions, inv_pos), model.lm_head.weight, targets, top_p,
        trainable_rows=rows, mask=mask,
    )


# The tokenizer a row's tool grammar is replayed over (`common.tool_grammar.info_from_base`): the learner's --base
# (its tokenizer with the Neuralese role markers is the served export's). Set by the trainers (exp0_sft, grpo).
LAW_BASE = {'path': None}


def law_mask(chains, vocab_size):
    """``lfm3_fast_train.HeadMask`` of the targets of ``chains`` packed back to back (``row_tensors``' order): the
    sampling-law masks their calls were drawn under (`lower_rollout_turns.sampled_call`: a tool grammar, guidance bans;
    `common.tool_grammar.row_masks`), or None when no call was. The learner then scores each such target under the law
    the engine drew it from, for the policy, the reference and the behaviour ratio alike."""
    from natlang_neuralese.common import tool_grammar
    rows, which, tables, seen, offset = [], [], [], {}, 0
    grammar = None
    for chain in chains:
        for _, length, row in chain['segs']:
            if row.get('tool_grammar') is not None or row.get('bans'):
                if grammar is None and row.get('tool_grammar') is not None:
                    if LAW_BASE['path'] is None:
                        raise ValueError('a call drawn under a tool grammar needs exp0_sft.LAW_BASE (the --base tokenizer)')
                    grammar = tool_grammar.info_from_base(LAW_BASE['path'])
                info, sha = grammar or (None, None)
                table, index = tool_grammar.row_masks(row, info, sha, vocab_size)
                slots = []
                for mask in table:
                    key = mask.tobytes()
                    if key not in seen:
                        seen[key] = len(tables)
                        tables.append(mask)
                    slots.append(seen[key])
                hit = np.nonzero(index >= 0)[0]
                rows.extend((offset + hit).tolist())
                which.extend(slots[int(index[i])] for i in hit)
            offset += length
    if not rows:
        return None
    return lfm3_fast_train.HeadMask(np.asarray(rows, np.int64), np.stack(tables), np.asarray(which, np.int64))


# Ambient SFT (Daras et al., arXiv 2611.23229, Algorithm 1; DECISIONS 2026-11-20): with probability ``--ambient-p-clean``
# an optimizer step trains the plain SFT loss; otherwise it trains Temperature Matching, the cross-entropy from the frozen
# start checkpoint's temperature-T next-token distribution to the student's temperature-T distribution over the full
# vocabulary, at the same supervised positions and weights (KL(p_T,teacher || p_T,student) up to the teacher's entropy;
# no T^2 factor). In expectation: SFT + lambda * TM with lambda = (1 - p_c) / p_c. T -> inf is SFT, T = 1 is KD.
AMBIENT_TEMPERATURE = 2.5
AMBIENT_P_CLEAN = 0.75
AMBIENT_MODE = 'additive'


def ambient_clean(seed, step, p_clean):
    """The step's coin (one per optimizer step, Algorithm 1): True for a plain SFT step. Deterministic in (seed, step),
    so a rerun or a resume draws the same sequence."""
    if p_clean >= 1.:
        return True
    return random.Random(f'{seed}:ambient:{step}').random() < p_clean


def _tm_ce(weight, h, teacher_h, teacher_weight, temperature, sparse_ids=None, sparse_rows=None,
           teacher_sparse_ids=None, teacher_sparse_rows=None, allowed=None):
    # Preserve FP32 head logits (matching lfm3_fast._head_logits_chunk & serving engines) so tiny tm_kl
    # differences are not quantized into BF16 staircases near |logit| ~ 20.
    s_logits = lfm3_fast_train._head_logits_chunk(h, weight, sparse_ids, sparse_rows)
    s = s_logits.float() / temperature
    if allowed is not None:      # rows drawn under a sampling-law mask: both laws over the allowed tokens (law_mask)
        s = s.masked_fill(~allowed, float('-inf'))
    with torch.no_grad():
        t_logits = lfm3_fast_train._head_logits_chunk(teacher_h, teacher_weight,
                                                      teacher_sparse_ids, teacher_sparse_rows)
        t = t_logits.float() / temperature
        if allowed is not None:
            t = t.masked_fill(~allowed, float('-inf'))
        q = torch.softmax(t, -1)
        entropy = -torch.where(q > 0, q * torch.log_softmax(t, -1), 0.).sum(-1)
    return -torch.where(q > 0, q * torch.log_softmax(s, -1), 0.).sum(-1), entropy


def tm_ce(weight, h_rows, teacher_rows, teacher_weight, temperature, chunk=512, *,
          trainable_rows=None, teacher_trainable_rows=None, mask=None):
    """(per-row cross-entropy from softmax(teacher logits / T) to log_softmax(student logits / T), per-row teacher
    entropy (no grad)) over the full vocabulary (over the allowed tokens at the rows of ``mask``, a
    ``lfm3_fast_train.HeadMask``), with optional tied trainable sparse rows."""
    ces, entropies = [], []
    s_ids = trainable_rows.token_ids.to(h_rows.device) if trainable_rows is not None else None
    s_rows = trainable_rows.rows if trainable_rows is not None else None
    t_ids = teacher_trainable_rows.token_ids.to(teacher_rows.device) if teacher_trainable_rows is not None else None
    t_rows = teacher_trainable_rows.rows if teacher_trainable_rows is not None else None
    for start in range(0, len(h_rows), chunk):
        allowed = (mask.allowed_rows(start, min(len(h_rows), start + chunk), weight.shape[0], h_rows.device)
                   if mask is not None else None)
        args = (weight, h_rows[start:start + chunk], teacher_rows[start:start + chunk], teacher_weight, temperature,
                s_ids, s_rows, t_ids, t_rows, allowed)
        ce, entropy = (torch_checkpoint(_tm_ce, *args, use_reentrant=False) if torch.is_grad_enabled()
                       else _tm_ce(*args))
        ces.append(ce)
        entropies.append(entropy.detach())
    if not ces:
        empty = h_rows.new_zeros(0, dtype=torch.float32)
        return empty, empty
    return torch.cat(ces), torch.cat(entropies)


STUDENT_SOURCES = ('rl', 'rl-neuralese-graph')


def student_sampled(chain):
    """Whether a chain's targets are the student's own top-p samples (own GRPO successes, own Neuralese graph rows):
    a chain's ``sampled`` flag, else its source (``chain_source``)."""
    return bool(chain.get('sampled', chain_source(chain) in STUDENT_SOURCES))


def targets_nll(model, h, positions, targets, sampled, top_p, mask=None, *, inv_pos=None):
    """Per-target NLL: under each row's top-p nucleus (``token_nll_nucleus``) where ``sampled`` (bool per target), the
    full softmax elsewhere. The student sampled its own replies at top-p ``top_p``, so their likelihood is the
    nucleus-renormalized one; the full-softmax NLL of such samples is not zero in expectation on the student's own
    distribution: it drains the tail into the nucleus and so raises every token that sits inside it, ``</think>`` at
    the points where reasoning may end among them (sft-v4-run1's behaviour probe: hazard 0.546 -> 1.03; one fresh-Adam
    step on the base's own samples raised it 5x under the full NLL and lowered it under the nucleus NLL)."""
    law = {}
    if mask is not None:
        law['mask'] = mask
    if inv_pos is not None:
        law['inv_pos'] = inv_pos
    if top_p >= 1. or sampled is None or (sampled.device.type != 'tpu' and not bool(sampled.any())):
        return token_nll(model, h, positions, targets, **law)
    nll, nucleus, _ = token_nll_nucleus(model, h, positions, targets, top_p, **law)
    return torch.where(sampled, nucleus, nll)


def sampled_targets(chain):
    """Per target of ``chain`` (bool array): a row's own ``sampled`` flags where it declares them (a bool, or one per
    target: filled-reasoning rows mix the student's sampled think block with the teacher action after it,
    ``filled_reasoning.py``), else the chain's ``student_sampled``."""
    default = student_sampled(chain)
    parts = []
    for _, length, row in chain['segs']:
        flags = row.get('sampled', default)
        flags = np.asarray(flags, bool)
        parts.append(np.broadcast_to(flags, (length,)) if flags.ndim == 0 else flags)
        if len(parts[-1]) != length:
            raise ValueError(f"row {row.get('id')}: {len(parts[-1])} sampled flags for {length} targets")
    return np.concatenate(parts) if parts else np.zeros(0, bool)


def sampled_mask(chains, device):
    """Per-target ``sampled_targets`` flags of chains packed back to back (``row_tensors`` order)."""
    parts = [np.ascontiguousarray(sampled_targets(chain)) for chain in chains]
    if not parts:
        return torch.zeros(0, dtype=torch.bool, device=device)
    return torch.from_numpy(np.concatenate(parts)).to(device)


def sampled_mask_if_any(chains, device):
    """Like ``sampled_mask`` but returns ``None`` on CPU when no target is student-sampled (zero TPU D2H sync)."""
    parts = [np.ascontiguousarray(sampled_targets(chain)) for chain in chains]
    if not parts or not any(bool(p.any()) for p in parts):
        return None
    return torch.from_numpy(np.concatenate(parts)).to(device)


def chain_tensors(chain, device):
    ids = torch.from_numpy(chain['ids'].astype(np.int64)).to(device)
    positions = np.concatenate([np.arange(start - 1, start + length - 1) for start, length, _ in chain['segs']])
    targets = np.concatenate([row['sample'] for _, _, row in chain['segs']])
    return ids, torch.from_numpy(positions).to(device), torch.from_numpy(targets.astype(np.int64)).to(device)


def chain_weights(chain, device):
    """Per-target loss weights (ones unless the segments declare them)."""
    weights = np.concatenate([row['weight'] if 'weight' in row else np.ones(length, np.float32)
                              for _, length, row in chain['segs']])
    return torch.from_numpy(weights.astype(np.float32)).to(device)


def empty_think_lead(sample, close_id, blank):
    """Leading tokens of ``sample`` that are the template's empty think block: ``</think>`` as the first token (the
    generation prompt opens the block) and the whitespace tokens after it (``blank(id)``); 0 when the reply reasons."""
    if not len(sample) or int(sample[0]) != close_id:
        return 0
    end = 1
    while end < len(sample) and blank(int(sample[end])):
        end += 1
    return end


def mask_empty_think(chains, tokenizer):
    """Zero the loss weight of every row's leading empty think block in ``chains`` (in place); returns the rows changed.

    A reply that was not sampled by the student and carries no reasoning (a written or dataset target: operator seeds,
    operator consumers' exact answers) renders the template's empty think block, ``</think>`` at the first target
    position. Training it teaches the student to close its reasoning at once on ordinary calls; no verified outcome
    selects that (the same rule as ``sft_sources.think_context`` for teacher replies). So is the first token after it,
    predicted at the ``</think>`` position the student never reaches (``serve.targets.empty_think_first_end``,
    opt-out ``NATLANG_EMPTY_THINK_FIRST=train``). The rest of the action trains."""
    import os
    first = os.environ.get('NATLANG_EMPTY_THINK_FIRST', 'context') != 'train'
    close_id = tokenizer.convert_tokens_to_ids('</think>')
    cache = {}

    def blank(token):
        if token not in cache:
            cache[token] = not tokenizer.decode([token]).strip()
        return cache[token]

    eos_ids = vocabulary_ids(tokenizer, ('<|im_end|>', '<|endoftext|>'))
    eos_attr = getattr(tokenizer, 'eos_token_id', None)
    if isinstance(eos_attr, int) and eos_attr >= 0:
        eos_ids.add(eos_attr)
    changed = 0
    for chain in chains:
        for _, length, row in chain['segs']:
            lead = empty_think_lead(row['sample'], close_id, blank)
            if not lead:
                continue
            if first:
                # Mirror serve/targets.py empty_think_first_end: never mask the ONLY non-EOS content token of a
                # 1-token reasoning-free answer (which would leave only <|im_end|> supervised at weight 1.0).
                # Stop at the first EOS token at or after `lead` so trailing template separators after <|im_end|>
                # (masked by mask_after_end) are never counted as content tokens.
                sample = row['sample']
                content_end = next((i for i in range(lead, length) if int(sample[i]) in eos_ids), length)
                if lead + 1 < content_end:
                    lead = min(lead + 1, length)
            weight = np.array(row['weight'], np.float32) if 'weight' in row else np.ones(length, np.float32)
            if weight[:lead].any():
                weight[:lead] = 0
                row['weight'] = weight
                changed += 1
    return changed


def vocabulary_ids(tokenizer, tokens):
    """Ids of those ``tokens`` the vocabulary has (never the unknown-token id a tokenizer gives for a missing one)."""
    vocab = tokenizer.get_vocab() if hasattr(tokenizer, 'get_vocab') else None
    ids = set()
    for token in tokens:
        if vocab is not None:
            if token in vocab:
                ids.add(int(vocab[token]))
            continue
        try:
            index = tokenizer.convert_tokens_to_ids(token)
        except (ValueError, KeyError):
            continue
        if isinstance(index, int) and index >= 0:
            ids.add(index)
    return ids


def mask_after_end(chains, tokenizer):
    """Zero the loss weight of every target after a row's first end-of-turn token (in place); returns the rows changed.

    The actor stops at the end token; what a chat template writes after it (LFM3: the newline before the next turn) is
    never sampled. ``serve.chat.assistant_reply`` returned that separator as part of the reply, so all 535 operator
    chains of sft-warmup-20261118-v1 trained ``<|im_end|>`` followed by ``\n``."""
    ends = vocabulary_ids(tokenizer, ('<|im_end|>', '<|endoftext|>'))
    changed = 0
    for chain in chains:
        for _, length, row in chain['segs']:
            hits = np.flatnonzero(np.isin(row['sample'], list(ends)))
            if not len(hits) or hits[0] + 1 >= length:
                continue
            weight = np.array(row['weight'], np.float32) if 'weight' in row else np.ones(length, np.float32)
            if weight[hits[0] + 1:].any():
                weight[hits[0] + 1:] = 0
                row['weight'] = weight
                changed += 1
    return changed


def mask_second_close(chains, tokenizer):
    """Zero the loss weight of every row's second and later ``</think>`` and of what follows each up to the action
    (``second_close_mask``; in place); returns the rows changed."""
    close_id = tokenizer.convert_tokens_to_ids('</think>')
    stops = vocabulary_ids(tokenizer, SECOND_CLOSE_STOPS)
    changed = 0
    for chain in chains:
        for _, length, row in chain['segs']:
            mask = second_close_mask(row['sample'], close_id, stops)
            if mask is None:
                continue
            weight = np.array(row['weight'], np.float32) if 'weight' in row else np.ones(length, np.float32)
            if (weight * (1 - mask)).any():
                row['weight'] = weight * mask
                changed += 1
    return changed


def context_masks(chains, tokenizer, second_close=True):
    """The load-time target rules every learner applies to prebuilt chains, whatever built them (in place): a leading
    empty think block is context (``mask_empty_think``) and nothing after the end of turn trains (``mask_after_end``).
    A second ``</think>`` in a reply and what follows it up to the action are context too (``mask_second_close``;
    ``second_close`` False opts out). Returns the rows each changed."""
    return {'empty_think_rows': mask_empty_think(chains, tokenizer), 'after_end_rows': mask_after_end(chains, tokenizer),
            **({'second_close_rows': mask_second_close(chains, tokenizer)} if second_close else {})}


def packed_rows(chains, max_tokens):
    """Greedy, order-preserving packing of ``chains`` into rows of at most ``max_tokens`` tokens (a longer chain is a row
    alone; ``max_tokens`` 0: one chain per row). Returns lists of chains."""
    rows, row, size = [], [], 0
    for chain in chains:
        n = len(chain['ids']) + source_tokens(chain)
        if row and (not max_tokens or size + n > max_tokens):
            rows.append(row)
            row, size = [], 0
        row.append(chain)
        size += n
    if row:
        rows.append(row)
    return rows


def row_positions_np(row, starts=None):
    """CPU int64 array of target hidden-row indices matching ``row_tensors(row, ..., starts)`` (zero device sync)."""
    starts = starts or [0] * len(row)
    lengths = [len(chain['ids']) - start for chain, start in zip(row, starts)]
    offsets = np.cumsum([0] + lengths[:-1])
    parts = [
        np.concatenate([np.arange(start_i - 1, start_i + length_i - 1, dtype=np.int64)
                        for start_i, length_i, _ in chain['segs']]) + int(o - start)
        for chain, o, start in zip(row, offsets, starts)
    ]
    return np.concatenate(parts) if parts else np.zeros(0, dtype=np.int64)


def row_tensors(row, device, starts=None):
    """(ids, positions, targets, weights, lengths) of chains packed back to back (`lfm3_fast_train.hidden` lengths).
    ``starts``: each chain from this row on (its rows before are a prefix tree's past; its targets all after it)."""
    starts = starts or [0] * len(row)
    parts = [chain_tensors(chain, device) for chain in row]
    lengths = [len(chain['ids']) - start for chain, start in zip(row, starts)]
    offsets = np.cumsum([0] + lengths[:-1])
    ids = torch.cat([p[0][start:] for p, start in zip(parts, starts)])
    positions = torch.cat([p[1] + int(o - start) for p, o, start in zip(parts, offsets, starts)])
    targets = torch.cat([p[2] for p in parts])
    weights = torch.cat([chain_weights(chain, device) for chain in row])
    return ids, positions, targets, weights, lengths


def source_tokens(chain):
    """Tokens of the pass-through producer documents a chain's imports (and transitive nested imports) add to its forward."""
    sources = _chain_sources(chain)
    seen, stack, total = set(), [key for _, key in chain.get('imports') or ()], 0
    while stack:
        key = stack.pop()
        if key in seen or key not in sources:
            continue
        seen.add(key)
        spec = sources[key]
        total += len(spec['ids'])
        for _, dep in spec.get('imports') or ():
            if dep not in seen:
                stack.append(dep)
    return total


def row_inputs(row, device, passthrough=True, fixed=None, starts=None):
    """(ids, positions, targets, weights, lengths, imports) of chains packed back to back (``row_tensors``, ``starts``:
    continuations of a prefix tree's past, which carry no imports) with their imports' producer documents appended as
    more documents and ``hidden``'s pass-through ``imports`` (``lfm3_fast_train.passthrough_plan``; ``passthrough``
    False: the same state detached). ``fixed``: (rows) -> ``import_tensors`` of imports without a producer document (the
    actor's stored state); without it they are refused."""
    if starts and any(start and chain.get('imports') for chain, start in zip(row, starts)):
        raise ValueError('a chain that imports Neuralese state is never a continuation of a shared prefix')
    ids, positions, targets, weights, lengths = row_tensors(row, device, starts)
    offsets = np.cumsum([0] + lengths[:-1])
    plan = lfm3_fast_train.passthrough_plan([(int(o), chain.get('imports') or (), _chain_sources(chain))
                                             for o, chain in zip(offsets, row)], len(ids), frozen_all=not passthrough)
    if plan['fixed'] and fixed is None:
        raise ValueError(f'{len(plan["fixed"])} imports without a producer document and no stored-state reader')
    if plan['documents']:
        ids = torch.cat([ids] + [torch.from_numpy(np.asarray(d, np.int64)).to(device) for d in plan['documents']])
        lengths = lengths + [len(d) for d in plan['documents']]
    stored = fixed(plan['fixed']) if plan['fixed'] else None
    return ids, positions, targets, weights, lengths, lfm3_fast_train.passthrough_tensors(plan, device, stored)


DEFAULT_SFT_TOKEN_OVERRIDE_LR_SCALE = 0.5


def count_positive_target_tokens(chains, token_ids):
    """Count positive-weight training target occurrences per token id across ``chains``."""
    target_set = tuple(dict.fromkeys(int(i) for i in token_ids))
    counts = {tid: 0 for tid in target_set}
    if not target_set:
        return counts
    lookup = set(target_set)
    for chain in chains:
        if chain.get('decision_objective'):
            span = decision_reasoning_span(chain)
            if span is not None:
                prompt = chain['decision']['prompt']
                for tid in prompt[span[0]:span[1]]:
                    ti = int(tid)
                    if ti in lookup:
                        counts[ti] += 1
            chosen_idx = chain['decision'].get('chosen')
            options = chain['decision'].get('options') or ()
            if chosen_idx is not None and 0 <= int(chosen_idx) < len(options):
                for tid in options[int(chosen_idx)]:
                    ti = int(tid)
                    if ti in lookup:
                        counts[ti] += 1
            continue
        ids = chain.get('ids')
        if ids is None:
            continue
        for start, length, row in chain.get('segs') or ():
            seg_ids = ids[start:start + length]
            weights = row.get('weight')
            if weights is None:
                for tid in seg_ids:
                    ti = int(tid)
                    if ti in lookup:
                        counts[ti] += 1
            else:
                for tid, w in zip(seg_ids, weights):
                    if float(w) > 0.0:
                        ti = int(tid)
                        if ti in lookup:
                            counts[ti] += 1
    return counts


def resolve_token_override_lr_scale(requested, chains, override_ids, *, default=DEFAULT_SFT_TOKEN_OVERRIDE_LR_SCALE):
    """Resolve effective ``token_override_lr_scale`` for SFT.

    When ``requested`` is explicitly set (e.g. ``--token-override-lr-scale 10.0`` for legacy behavior or ``0.0``),
    honors it verbatim. Otherwise defaults to ``default`` (0.5), and auto-zeros to ``0.0`` when ``chains`` contain
    zero positive-weight targets among ``override_ids`` (preventing one-sided negative softmax drift on pretrained
    ``<think>``/``</think>`` rows when reasoning is masked as zero-weight context).
    Returns ``(effective_scale, positive_counts, auto_zeroed)``.
    """
    counts = count_positive_target_tokens(chains, override_ids or ())
    if requested is not None:
        return float(requested), counts, False
    if override_ids and sum(counts.values()) == 0:
        return 0.0, counts, True
    return float(default), counts, False


def _segment_on_policy_mass(length, row):
    raw_topk = row.get('teacher_topk')
    if raw_topk is None:
        return 0.0
    unpacked = unpack_aligned_topk(raw_topk)
    if unpacked.num_aligned == 0:
        return 0.0
    pos = unpacked.positions
    pos = pos[(pos >= 0) & (pos < int(length))]
    if not len(pos):
        return 0.0
    if 'weight' in row:
        return float(np.asarray(row['weight'], dtype=np.float32)[pos].sum())
    return float(len(pos))


def chain_mass(chain):
    if chain.get('decision_objective'):
        return DECISION_MASS + chain.get('decision_reasoning', 0)
    chain_on_pol = bool(chain.get('on_policy_only', False))
    total = 0.0
    for _, length, row in chain['segs']:
        if bool(row.get('on_policy_only', chain_on_pol)):
            total += _segment_on_policy_mass(length, row)
        else:
            total += float(row['weight'].sum() if 'weight' in row else length)
    return float(total)


def chains_have_tinker_topk(chains):
    """Return True if any chain/segment carries aligned ``teacher_topk`` targets or ``on_policy_only`` flags."""
    for chain in chains:
        if chain.get('on_policy_only'):
            return True
        for _, _, row in chain.get('segs') or ():
            if row.get('teacher_topk') is not None or row.get('on_policy_only'):
                return True
    return False


def attach_tinker_topk_sidecar(chains, sidecar_path):
    """Attach aligned ``teacher_topk`` (and ``on_policy_only``) entries from a sidecar onto chain segments in place."""
    entries = load_topk_sidecar(sidecar_path)
    by_pair = {}
    by_sample = {}
    by_meta = {}
    for entry in entries:
        if entry.get('teacher_topk') is None and not entry.get('on_policy_only'):
            continue
        p_sha = entry.get('prompt_sha256')
        s_sha = entry.get('sample_sha256')
        seq_len = int(entry.get('seq_len') or 0)
        if p_sha and s_sha:
            by_pair[(str(p_sha), str(s_sha))] = entry
        if s_sha and seq_len > 0:
            by_sample.setdefault((str(s_sha), seq_len), entry)
        task_id = entry.get('task_id')
        if task_id is not None and seq_len > 0:
            inv = str(entry.get('invocation') or 'root')
            idx = int(entry.get('index', 0))
            by_meta.setdefault((str(task_id), inv, idx, seq_len), entry)

    total_segs = 0
    matched_segs = 0
    aligned_tokens = 0
    on_policy_segs = 0
    for chain in chains:
        ids = chain.get('ids')
        task_id = chain.get('task')
        for start, length, row in chain.get('segs') or ():
            total_segs += 1
            sample = row.get('sample')
            if sample is None:
                continue
            seg_len = int(length)
            s_sha = token_ids_sha256(sample)
            p_sha = token_ids_sha256(ids[:int(start)]) if ids is not None else None
            hit = by_pair.get((p_sha, s_sha)) if p_sha else None
            if hit is None:
                hit = by_sample.get((s_sha, seg_len))
            if hit is None and task_id is not None:
                inv = str(row.get('invocation') or 'root')
                idx = int(row.get('index', 0))
                hit = by_meta.get((str(task_id), inv, idx, seg_len))
            if hit is None:
                continue
            if hit.get('teacher_topk') is not None:
                row['teacher_topk'] = hit['teacher_topk']
                unpacked = unpack_aligned_topk(hit['teacher_topk'])
                aligned_tokens += unpacked.num_aligned
            if hit.get('on_policy_only'):
                row['on_policy_only'] = True
                on_policy_segs += 1
            matched_segs += 1
    return {
        'sidecar': str(sidecar_path),
        'entries': len(entries),
        'total_segments': total_segs,
        'matched_segments': matched_segs,
        'aligned_tokens': aligned_tokens,
        'on_policy_segments': on_policy_segs,
    }


# The decision objective (``--no-decision-objective`` opts out; plans/semantic-fp/05 O3). A decision readout (natlang
# ``decide``, a ``readout: decision`` call) is scored, not sampled: the runtime reads softmax(s) over the options'
# sequence log-probabilities s_o = sum_t log p(c_{o,t} | prompt, c_{o,<t}) (``serve.native_learning._score_rendered``,
# the SGLang actor's ``sglang_score``). Its chain trains the proper log score of that readout,
# -sum_o y_o log softmax(s)_o (``common.decision_objective.decision_loss``, the native-graph trainer's
# ``train.decision_supervision``), with y the verified choice (own and teacher successes; a teacher distribution where
# its endpoint returned option log-probabilities). It raises the chosen option and lowers the competing ones; the
# token CE of the chosen reply alone cannot lower a wrongly preferred option. One decision counts as one target unit of
# the step's loss mass, like one invocation of the own-output objective.
DECISION_MASS = 1.
DECISION_RULE = 'logLoss'


def mark_decision_objective(chains, on=True, reasoning=True):
    """Mark the decision chains (``chains_of``: a row with its ``decision`` option set) of ``chains`` for the decision
    objective (in place; ``on`` False: they train as the plain token CE of the chosen reply, once per row: the later
    field steps of a field-mode row, ``decision_step``, are removed). A reasoned readout's decision (``reasoning_span``,
    the student's own sampled reasoning in its prompt, ``sft_sources.render_decision``) also trains that span as token
    CE (``decision_reasoning``: its token count, its loss mass besides the decision's); ``reasoning`` False: the choice
    only. With ``on`` False the plain row holds the reasoning and the reply and trains them once. Returns the count."""
    if not on:
        chains[:] = [chain for chain in chains if not chain.get('decision_step')]
    count = 0
    for chain in chains:
        if chain.get('decision') is not None:
            chain['decision_objective'] = bool(on)
            span = chain['decision'].get('reasoning_span')
            chain['decision_reasoning'] = int(span[1] - span[0]) if on and reasoning and span is not None else 0
            count += 1
    return count


def decision_parts(chain):
    """(prompt ids, option continuation ids, target probabilities) of a decision chain; the prompt ends with the tokens
    every option shares ('prefix')."""
    start, _, row = chain['segs'][0]
    decision = chain['decision']
    options = [np.asarray(ids, np.int64) for ids in decision['options']]
    if len(options) < 2 or any(not len(ids) for ids in options):
        raise ValueError('a decision needs at least two nonempty option continuations')
    if 'probabilities' in decision:
        target = [float(p) for p in decision['probabilities']]
    else:
        target = [1. if index == decision['label'] else 0. for index in range(len(options))]
    # the tokens every option shares are prompt (serve.native_learning.decision_items, sft_sources 'prefix')
    prompt = np.asarray(chain['ids'][:start], np.int64)
    if decision.get('prefix') is not None and len(decision['prefix']):
        prompt = np.concatenate([prompt, np.asarray(decision['prefix'], np.int64)])
    return prompt, options, target


def decision_alternatives(chain):
    """Per option its other token sequences (a split-tokenized readout, ``decision_items`` split_tokenization; the
    option scores as the logsumexp over all its sequences), empty lists when the row carries none."""
    decision = chain['decision']
    alternatives = decision.get('alternatives')
    if alternatives is None:
        return [[] for _ in decision['options']]
    if len(alternatives) != len(decision['options']) or any(not len(ids) for alts in alternatives for ids in alts):
        raise ValueError('decision alternatives are nonempty sequences, one list per option')
    return [[np.asarray(ids, np.int64) for ids in alts] for alts in alternatives]


def decision_reasoning_span(chain):
    """The (start, stop) of a decision chain's reasoning in its decision prompt that trains as token CE, or None
    (no reasoned readout, or ``mark_decision_objective`` turned it off)."""
    if not chain.get('decision_reasoning'):
        return None
    start, stop = (int(v) for v in chain['decision']['reasoning_span'])
    if not 0 < start < stop or stop - start != chain['decision_reasoning']:
        raise ValueError('a decision reasoning span lies in its prompt after the first token')
    return start, stop


def decision_tokens(chain, single_pass=None):
    prompt, options, _ = decision_parts(chain)
    seqs = options + [a for alts in decision_alternatives(chain) for a in alts]
    has_imports = decision_passthrough_enabled() and bool(chain.get('imports'))
    use_single = (os.environ.get('NATLANG_SFT_SINGLE_PASS_DECISION', '1') != '0'
                  if single_pass is None else bool(single_pass))
    if use_single and not has_imports and len(prompt) > 0 and all(len(ids) == 1 for ids in seqs):
        return len(prompt)
    return sum(len(prompt) + len(ids) for ids in seqs) + (source_tokens(chain) if has_imports else 0)


def decision_backward(model, forward, chains, denominator, pack_tokens, activation_gb, fast=True, mark=None,
                      backward=True, student_top_p=1., *, margin_weight=0.0, margin_target=2.0, brier_weight=0.0,
                      hidden_distill_weight=0.0, single_pass=None, soft_margin_mode='scale_by_gap',
                      passthrough=True, fixed=None):
    """Forward and backward of the decision objective over ``chains`` (decision chains), the loss
    sum(DECISION_MASS * objective + reasoning NLL) / ``denominator``. Every option is its prompt followed by its closed
    continuation; a decision's options (and, on the fast path, several decisions up to ``pack_tokens``) run as packed
    documents of one forward, so its option scores share one graph. When all options (and alternatives) of a decision
    are single tokens (and the chain carries no imported Neuralese state), the prompt runs ONCE and all option
    log-probabilities are gathered at position ``len(prompt) - 1`` (exact same scores and gradients as K packed copies;
    ``NATLANG_SFT_SINGLE_PASS_DECISION=0`` opts out). When a decision chain carries ``imports`` and producer documents
    (``sources`` / ``producer_docs``) and ``NATLANG_SFT_DECISION_PASSTHROUGH != '0'``, single-pass is disabled for that
    chain and the producer documents + ``lfm3_fast_train.passthrough_tensors`` are forwarded through
    ``forward(model, ids, lengths, imports)`` so gradients from ``decision_loss`` flow through the Neuralese span back
    into the emitting producer (matching ``grpo.py::decision_inputs``; ``passthrough=False`` detaches imported spans).
    Scores use the full softmax, as the readout does.
    A reasoned readout's chain (``decision_reasoning`` > 0, ``mark_decision_objective``) also takes the token NLL of
    its reasoning span (under ``student_top_p`` nucleus NLL when < 1 on the fast path, matching ``targets_nll``).
    When ``hidden_distill_weight > 0`` and a chain carries ``decision['teacher_hidden']``, adds
    ``DECISION_MASS * hidden_distill_weight * hidden_distillation_loss(last_h, teacher_hidden)`` in the same forward.
    Returns (sum of the weighted loss, tokens computed, {'decisions', 'ce', 'margin', 'brier', 'correct',
    'reasoning_tokens', 'reasoning_nll', 'hidden_loss', 'hidden_count'}); ``backward`` False: no backward (validation, under ``torch.no_grad``)."""
    from natlang_neuralese.common.decision_objective import (
        decision_loss, decision_metrics, hidden_distillation_loss, option_sequence_scores, sequence_owner,
    )
    use_single = (os.environ.get('NATLANG_SFT_SINGLE_PASS_DECISION', '1') != '0'
                  if single_pass is None else bool(single_pass))
    use_dec_passthrough = decision_passthrough_enabled()
    mark = mark or (lambda name, since: time.time())
    device = model.lm_head.weight.device
    total, computed = 0., 0
    report = {'decisions': 0, 'ce': 0., 'margin': 0., 'brier': 0., 'correct': 0,
              'reasoning_tokens': 0, 'reasoning_nll': 0., 'hidden_loss': 0., 'hidden_count': 0}
    groups, group, size = [], [], 0
    for chain in chains:
        n = decision_tokens(chain, single_pass=use_single)
        if group and (not fast or not pack_tokens or size + n > pack_tokens):
            groups.append(group)
            group, size = [], 0
        group.append(chain)
        size += n
    if group:
        groups.append(group)
    for group in groups:
        t = time.time()
        parts = [decision_parts(chain) for chain in group]
        # each option's sequences: its canonical continuation, then (after all options) its split-form alternatives
        alternatives = [decision_alternatives(chain) for chain in group]
        owners = [sequence_owner(len(options), alts) for (_, options, _), alts in zip(parts, alternatives)]
        sequences = [options + [a for alt in alts for a in alt] for (_, options, _), alts in zip(parts, alternatives)]
        reasoning = [decision_reasoning_span(chain) for chain in group]
        explicit_labels = [
            int(chain['decision']['label'])
            if isinstance(chain['decision'].get('label'), int)
            and not isinstance(chain['decision'].get('label'), bool)
            else None
            for chain in group
        ]
        teacher_hiddens = [chain['decision'].get('teacher_hidden') for chain in group]
        # per document: its local target positions and tokens (spans in order: a reasoned decision's reasoning span
        # on its first option's document, then each option's continuation)
        documents, local, targets, spans, span_is_reasoning = [], [], [], [], []
        decision_doc_pos: list[tuple[int, int]] = []  # (doc_index, prompt_last_pos) per decision in group
        plan_parts = []
        doc_offset = 0
        for chain, (prompt, _, _), options, span in zip(group, parts, sequences, reasoning):
            if span is not None and span[1] > len(prompt):
                raise ValueError('a decision reasoning span lies in its prompt')
            chain_imports = [tuple(i) for i in (chain.get('imports') or ())] if use_dec_passthrough else []
            chain_sources = _chain_sources(chain) if chain_imports else {}
            chain_use_single = use_single and not chain_imports
            decision_doc_pos.append((len(documents), len(prompt) - 1))
            if chain_use_single and len(prompt) > 0 and all(len(ids) == 1 for ids in options):
                at_rows, at_ids = [], []
                if span is not None:
                    at_rows.append(np.arange(span[0] - 1, span[1] - 1))
                    at_ids.append(prompt[span[0]:span[1]])
                    spans.append(span[1] - span[0])
                    span_is_reasoning.append(True)
                at_rows.append(np.full(len(options), len(prompt) - 1, dtype=np.int64))
                at_ids.append(np.array([int(ids[0]) for ids in options], dtype=np.int64))
                for _ in options:
                    spans.append(1)
                    span_is_reasoning.append(False)
                documents.append(prompt)
                doc_offset += len(prompt)
                local.append(np.concatenate(at_rows))
                targets.append(np.concatenate(at_ids))
                continue
            for k, ids in enumerate(options):
                at_rows, at_ids = [], []
                if k == 0 and span is not None:
                    at_rows.append(np.arange(span[0] - 1, span[1] - 1))
                    at_ids.append(prompt[span[0]:span[1]])
                    spans.append(span[1] - span[0])
                    span_is_reasoning.append(True)
                at_rows.append(np.arange(len(prompt) - 1, len(prompt) - 1 + len(ids)))
                at_ids.append(ids)
                spans.append(len(ids))
                span_is_reasoning.append(False)
                doc = np.concatenate([prompt, ids])
                if chain_imports:
                    plan_parts.append((doc_offset, chain_imports, chain_sources))
                documents.append(doc)
                doc_offset += len(doc)
                local.append(np.concatenate(at_rows))
                targets.append(np.concatenate(at_ids))
        need_hidden = hidden_distill_weight > 0.0 and any(th is not None for th in teacher_hiddens)
        last_hidden_states: list[torch.Tensor | None] = [None] * len(group)
        if fast:
            ids = torch.from_numpy(np.concatenate(documents)).to(device)
            lengths = [len(d) for d in documents]
            imports = None
            if plan_parts:
                plan = lfm3_fast_train.passthrough_plan(plan_parts, len(ids), frozen_all=not passthrough)
                if plan['fixed'] and fixed is None:
                    raise ValueError(f'{len(plan["fixed"])} imports without a producer document and no stored-state reader')
                if plan['documents']:
                    ids = torch.cat([ids] + [torch.from_numpy(np.asarray(d, np.int64)).to(device) for d in plan['documents']])
                    lengths = lengths + [len(d) for d in plan['documents']]
                stored = fixed(plan['fixed']) if plan['fixed'] else None
                imports = lfm3_fast_train.passthrough_tensors(plan, device, stored)
            if getattr(model, '_lfm3_fast', None) is not None:
                set_checkpointing(model, len(ids), activation_gb)
            h = forward(model, ids, lengths, imports) if imports is not None else forward(model, ids, lengths)
            group_computed = int(len(ids))
            offsets = np.cumsum([0] + [len(d) for d in documents[:-1]])
            if need_hidden:
                for idx, (doc_idx, pos_in_doc) in enumerate(decision_doc_pos):
                    if teacher_hiddens[idx] is not None:
                        last_hidden_states[idx] = h[int(offsets[doc_idx]) + int(pos_in_doc)]
            use_static = lfm3_fast_train._use_static_buckets(model, device.type, None)
            pos_np = np.concatenate([o + r for o, r in zip(offsets, local)])
            pos_t = torch.from_numpy(pos_np).to(device)
            tgt_t = torch.from_numpy(np.concatenate(targets)).to(device)
            if student_top_p < 1. and any(span_is_reasoning) and getattr(model, '_lfm3_fast', None) is not None:
                sampled_t = torch.from_numpy(np.concatenate([
                    np.full(n, is_r, dtype=bool) for n, is_r in zip(spans, span_is_reasoning)])).to(device)
                if use_static:
                    pos_t, tgt_t, _, sampled_t, _, orig_m = lfm3_fast_train.pad_head_batch(pos_t, tgt_t, sampled=sampled_t)
                    inv_cpu = lfm3_fast_train.build_gather_inverse(pos_np, int(h.shape[0]), padded_len=int(pos_t.shape[0]), orig_len=orig_m) if device.type == 'tpu' else None
                    inv_t = None if inv_cpu is None else inv_cpu.to(device)
                    nll = targets_nll(model, h, pos_t, tgt_t, sampled_t, student_top_p, inv_pos=inv_t)[:orig_m]
                else:
                    inv_cpu = lfm3_fast_train.build_gather_inverse(pos_np, int(h.shape[0])) if device.type == 'tpu' else None
                    inv_t = None if inv_cpu is None else inv_cpu.to(device)
                    nll = targets_nll(model, h, pos_t, tgt_t, sampled_t, student_top_p, inv_pos=inv_t)
            else:
                if use_static:
                    pos_t, tgt_t, _, _, _, orig_m = lfm3_fast_train.pad_head_batch(pos_t, tgt_t)
                    inv_cpu = lfm3_fast_train.build_gather_inverse(pos_np, int(h.shape[0]), padded_len=int(pos_t.shape[0]), orig_len=orig_m) if device.type == 'tpu' else None
                    inv_t = None if inv_cpu is None else inv_cpu.to(device)
                    nll = token_nll(model, h, pos_t, tgt_t, inv_pos=inv_t)[:orig_m]
                else:
                    inv_cpu = lfm3_fast_train.build_gather_inverse(pos_np, int(h.shape[0])) if device.type == 'tpu' else None
                    inv_t = None if inv_cpu is None else inv_cpu.to(device)
                    nll = token_nll(model, h, pos_t, tgt_t, inv_pos=inv_t)
        else:                        # the stock path: one document per forward
            if plan_parts:
                raise ValueError('imported Neuralese state in decision_backward needs the fast path (lfm3_fast_train)')
            doc_nlls = []
            doc_to_decision = {doc_idx: (idx, pos_in_doc) for idx, (doc_idx, pos_in_doc) in enumerate(decision_doc_pos)}
            for doc_idx, (d, r, c) in enumerate(zip(documents, local, targets)):
                doc_h = forward(model, torch.from_numpy(d).to(device))
                if need_hidden and doc_idx in doc_to_decision:
                    dec_idx, pos_in_doc = doc_to_decision[doc_idx]
                    if teacher_hiddens[dec_idx] is not None:
                        last_hidden_states[dec_idx] = doc_h[int(pos_in_doc)]
                doc_nlls.append(token_nll(model, doc_h, torch.from_numpy(r).to(device), torch.from_numpy(c).to(device)))
            nll = torch.cat(doc_nlls)
            group_computed = sum(len(d) for d in documents)
        sums = -torch.stack([part.sum() for part in nll.split(spans)])
        t = mark('decision_forward', t)
        loss, at = sums.new_zeros((), dtype=torch.float32), 0
        for idx, ((_, options, target), owner, span) in enumerate(zip(parts, owners, reasoning)):
            if span is not None:     # the student's own reasoning tokens: token CE, weight 1 each
                loss = loss - sums[at]
                report['reasoning_tokens'] += int(span[1] - span[0])
                report['reasoning_nll'] += float(-sums[at].detach())
                at += 1
            scores = option_sequence_scores(sums[at:at + len(owner)], owner, len(options))
            at += len(owner)
            true_label = explicit_labels[idx]
            obj = decision_loss(scores, rule=DECISION_RULE, probabilities=target,
                                margin_weight=margin_weight, margin_target=margin_target,
                                brier_weight=brier_weight, label=true_label,
                                soft_margin_mode=soft_margin_mode)
            loss = loss + DECISION_MASS * obj
            if need_hidden and teacher_hiddens[idx] is not None and last_hidden_states[idx] is not None:
                h_loss = hidden_distillation_loss(last_hidden_states[idx], teacher_hiddens[idx])
                loss = loss + DECISION_MASS * float(hidden_distill_weight) * h_loss
                report['hidden_loss'] += float(h_loss.detach())
                report['hidden_count'] += 1
            metrics = decision_metrics(scores, target, label=true_label)
            report['ce'] += metrics['ce']
            report['margin'] += metrics['margin']
            report['brier'] += metrics['brier']
            report['correct'] += metrics['correct']
            report['decisions'] += 1
        if backward:
            (loss / denominator).backward()
            mark('decision_backward', t)
        total += float(loss.detach())
        computed += group_computed
    return total, computed, report


OPEN_GOAL_SCOPES = ('vibestudio', 'all')


def in_open_goal_scope(chain, scope):
    """Whether a chain counts toward the open-goal shares: ``vibestudio`` (a build's default) counts the Vibestudio
    tasks' chains (open goals and historical assignments; a mixed expert-iteration build's other parts are outside the
    contract), ``all`` (and bundles from before the scope) every chain."""
    return scope in (None, 'all') or str(chain.get('task') or '').startswith('vibestudio:')


def open_goal_exposure(chains, scope=None):
    """Count distinct verified goals and training weight in the selected chains (those in ``scope``,
    ``in_open_goal_scope``)."""
    goals, trajectories = set(), set()
    open_mass = total_mass = 0.
    for chain in chains:
        if not in_open_goal_scope(chain, scope):
            continue
        mass = chain_mass(chain)
        if mass <= 0:
            continue
        trajectories.add((chain.get('part'), chain.get('task'), chain.get('round')))
        total_mass += mass
        if goal := chain.get('open_goal_fingerprint'):
            goals.add(goal)
            open_mass += mass
    return {
        'distinct_goals': len(goals),
        'trajectories': len(trajectories),
        'weighted_target_share': open_mass / (total_mass or 1.),
    }


def open_goal_depth_report(chains):
    """Report supervised open-goal weight by distance below the original root invocation."""
    weights = collections.Counter()
    goals = collections.defaultdict(set)
    for chain in chains:
        goal = chain.get('open_goal_fingerprint')
        if not goal:
            continue
        weight = chain_mass(chain)
        if weight > 0:
            depth = str(chain.get('open_goal_depth', 'unknown'))
            weights[depth] += weight
            goals[depth].add(goal)
    return {depth: {'distinct_goals': len(goals[depth]), 'weighted_target_tokens': weight}
            for depth, weight in weights.items()}


def check_open_goal_exposure(report, minimum):
    report['distinct_goal_share'] = report['distinct_goals'] / max(1, report['trajectories'])
    report['required_share'] = minimum
    if min(report['distinct_goal_share'], report['weighted_target_share']) < minimum:
        raise SystemExit(f'Open user goal minimum not met: {json.dumps(report, sort_keys=True)}')
    return report


def chain_loss_tokens(chain):
    return sum(length for _, length, _ in chain['segs'])


def chain_source(chain):
    """The source a chain came from: its round's prefix (``rl``, ``teacher``, ``rl-neuralese-graph``, ...)."""
    return str(chain.get('round')).split(':')[0]


def stratified_epoch(chains, rng):
    """One epoch's chain order with every source spread evenly over it: episodes (task, round; their chains stay in
    order and together) shuffled within each source, each placed at the midpoint of its share of its source's
    weighted tokens (``chain_mass``), all sources merged by that position. A cut into steps then gives every step about
    the source mix of the whole set. sft-v4-run1 (random order) drew 92 own chains of ~6k loss tokens among 16k: by
    chance steps 1-11 held 4% own tokens against 19% overall, at peak LR, and val-own NLL rose 0.532 -> 0.587; it fell
    back once own-rich steps came (steps 11-20: 34%)."""
    by_source = collections.defaultdict(lambda: collections.defaultdict(list))
    for index, chain in enumerate(chains):
        by_source[chain_source(chain)][(chain['task'], chain['round'])].append(index)
    placed = []
    for source in sorted(by_source):
        episodes = list(by_source[source].values())
        rng.shuffle(episodes)
        masses = [sum(chain_mass(chains[i]) for i in members) for members in episodes]
        total = sum(masses) or 1.
        done = 0.
        for members, mass in zip(episodes, masses):
            placed.append(((done + mass / 2) / total, rng.random(), members))
            done += mass
    placed.sort(key=lambda item: item[:2])
    return [index for _, _, members in placed for index in members]


def step_groups(chains, epochs, batch_loss_tokens, seed, grouped, stratified=False):
    """Optimizer steps (lists of chain indices) of at least ``batch_loss_tokens`` loss tokens each, counted as the loss
    counts them (``chain_mass``: zero-weight context tokens such as a teacher's think block do not fill a batch).
    Random order (``grouped`` False): one shuffled list over all epochs, cut in order; a last group under half a batch
    is dropped. Stratified (``grouped`` False, ``stratified``): the same cut over ``stratified_epoch`` orders. Grouped: per epoch, episodes (task, round) in lexicographic order of their first chain's tokens (so the
    chains that share a system prompt, task prompt or earlier calls are neighbours; ties and the cut offset random) with
    each episode's chains in order, cut into steps (a remainder under half a batch joins the epoch's last step) whose
    order is then shuffled: every chain exactly once per epoch, reproducible from ``seed``."""
    rng = random.Random(seed)
    if not grouped:
        order = []
        for _ in range(epochs):
            if stratified:
                order += stratified_epoch(chains, rng)
                continue
            epoch = list(range(len(chains)))
            rng.shuffle(epoch)
            order += epoch
        steps, group, tokens = [], [], 0
        for index in order:
            group.append(index)
            tokens += chain_mass(chains[index])
            if tokens >= batch_loss_tokens:
                steps.append(group)
                group, tokens = [], 0
        if group and tokens >= batch_loss_tokens // 2:
            steps.append(group)
        return steps
    episodes = collections.defaultdict(list)
    for index, chain in enumerate(chains):
        episodes[(chain['task'], chain['round'])].append(index)
    first = {key: chains[members[0]]['ids'].astype('>i4').tobytes() for key, members in episodes.items()}
    steps = []
    for _ in range(epochs):
        keys = list(episodes)
        rng.shuffle(keys)
        keys.sort(key=first.__getitem__)          # stable: identical first chains stay in random order
        shift = rng.randrange(len(keys)) if keys else 0
        keys = keys[shift:] + keys[:shift]         # batch boundaries differ between epochs
        epoch, group, tokens = [], [], 0
        for key in keys:
            for index in episodes[key]:
                group.append(index)
                tokens += chain_mass(chains[index])
                if tokens >= batch_loss_tokens:
                    epoch.append(group)
                    group, tokens = [], 0
        if group:
            if tokens >= batch_loss_tokens // 2 or not epoch:
                epoch.append(group)
            else:
                epoch[-1] += group
        rng.shuffle(epoch)
        steps += epoch
    return steps


def step_tree(chains, share_prefix_tokens):
    """The prefix tree of one step's chains (``lfm3_fast_train.prefix_tree``; 0: every chain whole): chains that import
    Neuralese state stay whole (they carry their producer documents in the same forward)."""
    plain = [i for i, chain in enumerate(chains) if not chain.get('imports')]
    nodes = lfm3_fast_train.remap_tree(lfm3_fast_train.prefix_tree(
        [chains[i]['ids'] for i in plain], [chains[i]['segs'][0][0] - 1 for i in plain], share_prefix_tokens), plain)
    return nodes + [{'start': 0, 'index': i} for i, chain in enumerate(chains) if chain.get('imports')]


def add_prefix_tree_args(parser):
    """The prefix tree's flags, shared by both learners (exp0_sft, grpo)."""
    parser.add_argument('--prefix-tree-mode', choices=lfm3_fast_train.PREFIX_TREE_MODES, default='levels',
                        help='shared prefixes: tree-mask (each batch one flattened forward, every token attending and '
                        'convolving along its own path), levels (level-by-level packed continuations over cached state), '
                        'off (every chain whole; as --share-prefix-tokens 0)')
    parser.add_argument('--prefix-retained-gb', type=float, default=-1.,
                        help='levels: what the shared prefixes keep until their backward (layer inputs, FP32 history keys '
                        'and values and their gradients), at most this; a larger step runs its prefix tree in parts '
                        '(lfm3_fast_train.prefix_parts, exact, shared ancestors recomputed per part). grpo-v4-run1 step 1 '
                        'held 229k prefix tokens (~31 GB) at once. It comes out of --activation-gb, so the default (-1) '
                        'picks the bound with the least estimated compute, prefix copies vs leaf layer recompute '
                        '(lfm3_fast_train.choose_retained_gb; 8 without an activation budget); N: a fixed bound (the '
                        'earlier default was 8); 0: unbounded')
    parser.add_argument('--tree-batch-tokens', type=int, default=-1,
                        help='tree-mask batch cap (prefixes once plus their continuations); default: the cap with the least '
                        'estimated compute, prefix copies vs layer recompute (lfm3_fast_train.plan_tree_batches)')


def prefix_tree_settings(args):
    """(share_prefix_tokens, mode) of the learner flags (``off``: no shared prefix)."""
    return (0, 'levels') if args.prefix_tree_mode == 'off' else (args.share_prefix_tokens, args.prefix_tree_mode)


def step_backward(model, forward, chains, denominator, pack_tokens, activation_gb, share_prefix_tokens, fast=True,
                  mark=None, passthrough=True, mode='levels', tree_batch_tokens=None, retained_gb=None, student_top_p=1.,
                  ambient=None, tinker_topk=None):
    """Forward and backward of one optimizer step's chains, the loss sum(weight * nll) / ``denominator``. Prefixes of at
    least ``share_prefix_tokens`` tokens that several chains share are computed once and every batch is packed into
    varlen rows of ``pack_tokens`` (`lfm3_fast_train.run_prefix_tree` in ``mode``, exact gradients); 0: every chain
    whole, packed.
    Chains that import Neuralese state stay whole and carry their producer documents in the same forward (``row_inputs``:
    the consumer's loss reaches the producer's state; ``passthrough`` False: detached). ``student_top_p`` < 1: the
    student's own sampled chains take the nucleus NLL (``targets_nll``).
    ``ambient`` (a Temperature Matching step, ``ambient_teacher_rows``): {'temperature', 'head' (the teacher's output
    weight), 'rows' {chain index: teacher hidden rows of its targets}}; the loss is then sum(weight * ``tm_ce``) /
    ``denominator`` instead, and ``ambient['kl']`` collects sum(weight * KL) (telemetry).
    ``tinker_topk`` (sparse top-K logit distillation): {'kl_weight', 'ce_weight', 'temperature', 'mode'}; when any
    segment in a microbatch carries aligned ``teacher_topk`` or ``on_policy_only=True``, applies
    ``chunked_sparse_topk_loss`` (pure KL with zero hard CE on ``on_policy_only`` failure chains) and accumulates
    ``kl_loss``, ``kl_weight_mass``, ``aligned_tokens``, and ``on_policy_tokens`` telemetry.
    Returns (sum of the weighted loss, tokens computed)."""
    mark = mark or (lambda name, since: time.time())
    device = model.lm_head.weight.device
    use_static = lfm3_fast_train._use_static_buckets(model, device.type, None)
    total_nll_acc = torch.zeros((), dtype=torch.float32, device=device)
    ambient_acc = {}
    topk_acc = {}

    def loss_of(h, positions, targets, weights, indices, sampled, pos_np=None):
        batch_chains = [chains[index] for index in indices]
        vocab_size = int(model.lm_head.weight.shape[0])
        mask = law_mask(batch_chains, vocab_size)
        orig_m = int(positions.shape[0])
        topk_batch = (
            collate_chain_batch_topk(batch_chains, device, vocab_size)
            if tinker_topk is not None
            else None
        )
        if topk_batch is not None:
            topk_ids, topk_lps, topk_mask, on_pol_mask = topk_batch
            if ambient is None:
                if use_static:
                    positions, targets, weights, sampled, _, orig_m = lfm3_fast_train.pad_head_batch(
                        positions, targets, weights, sampled,
                    )
                    pad_n = int(positions.shape[0]) - orig_m
                    if pad_n > 0:
                        k_w = int(topk_ids.shape[1])
                        topk_ids = torch.cat([topk_ids, torch.zeros((pad_n, k_w), dtype=torch.long, device=device)], dim=0)
                        topk_lps = torch.cat([topk_lps, torch.full((pad_n, k_w), float('-inf'), dtype=torch.float32, device=device)], dim=0)
                        topk_mask = torch.cat([topk_mask, torch.zeros((pad_n, k_w), dtype=torch.bool, device=device)], dim=0)
                        on_pol_mask = torch.cat([on_pol_mask, torch.zeros((pad_n,), dtype=torch.bool, device=device)], dim=0)
                inv_pos = None
                if device.type == 'tpu' and pos_np is not None:
                    inv_cpu = lfm3_fast_train.build_gather_inverse(
                        pos_np, int(h.shape[0]), padded_len=int(positions.shape[0]), orig_len=orig_m,
                    )
                    inv_pos = None if inv_cpu is None else inv_cpu.to(device)
                h_rows = (
                    lfm3_fast_train.gather_rows(h, positions, inv_pos)
                    if inv_pos is not None
                    else h.index_select(0, positions)
                )
                distill_loss, kl_det, _ce_det, aligned_det = chunked_sparse_topk_loss(
                    h_rows,
                    model.lm_head.weight,
                    targets,
                    topk_ids,
                    topk_lps,
                    topk_mask,
                    on_policy_only=on_pol_mask,
                    kl_weight=float(tinker_topk.get('kl_weight', TINKER_TOPK_DEFAULT_KL_WEIGHT)),
                    ce_weight=tinker_topk.get('ce_weight'),
                    temperature=float(tinker_topk.get('temperature', TINKER_TOPK_DEFAULT_TEMP)),
                    mode=str(tinker_topk.get('mode', TINKER_TOPK_DEFAULT_MODE)),
                    trainable_rows=getattr(model, '_lfm3_trainable_rows', None),
                    mask=mask,
                )
                pos_w = weights > 0
                al_active = aligned_det & pos_w
                topk_acc['kl_loss'] = topk_acc.get('kl_loss', torch.zeros((), dtype=torch.float32, device=device)) + (
                    kl_det * weights * aligned_det.float()
                ).sum()
                topk_acc['kl_weight_mass'] = topk_acc.get('kl_weight_mass', torch.zeros((), dtype=torch.float32, device=device)) + (
                    weights * aligned_det.float()
                ).sum()
                topk_acc['aligned_tokens'] = topk_acc.get('aligned_tokens', torch.zeros((), dtype=torch.long, device=device)) + al_active.sum()
                topk_acc['on_policy_tokens'] = topk_acc.get('on_policy_tokens', torch.zeros((), dtype=torch.long, device=device)) + (al_active & on_pol_mask).sum()
                return distill_loss * weights

            teacher = torch.cat([ambient['rows'][index] for index in indices])
            if use_static:
                positions, targets, weights, sampled, teacher, orig_m = lfm3_fast_train.pad_head_batch(
                    positions, targets, weights, sampled, extra_rows=teacher,
                )
                pad_n = int(positions.shape[0]) - orig_m
                if pad_n > 0:
                    k_w = int(topk_ids.shape[1])
                    topk_ids = torch.cat([topk_ids, torch.zeros((pad_n, k_w), dtype=torch.long, device=device)], dim=0)
                    topk_lps = torch.cat([topk_lps, torch.full((pad_n, k_w), float('-inf'), dtype=torch.float32, device=device)], dim=0)
                    topk_mask = torch.cat([topk_mask, torch.zeros((pad_n, k_w), dtype=torch.bool, device=device)], dim=0)
                    on_pol_mask = torch.cat([on_pol_mask, torch.zeros((pad_n,), dtype=torch.bool, device=device)], dim=0)
            inv_pos = None
            if device.type == 'tpu' and pos_np is not None:
                inv_cpu = lfm3_fast_train.build_gather_inverse(
                    pos_np, int(h.shape[0]), padded_len=int(positions.shape[0]), orig_len=orig_m,
                )
                inv_pos = None if inv_cpu is None else inv_cpu.to(device)
            h_rows = lfm3_fast_train.gather_rows(h, positions, inv_pos) if inv_pos is not None else h.index_select(0, positions)
            distill_loss, kl_det, _ce_det, aligned_det = chunked_sparse_topk_loss(
                h_rows,
                model.lm_head.weight,
                targets,
                topk_ids,
                topk_lps,
                topk_mask,
                on_policy_only=on_pol_mask,
                kl_weight=float(tinker_topk.get('kl_weight', TINKER_TOPK_DEFAULT_KL_WEIGHT)),
                ce_weight=tinker_topk.get('ce_weight'),
                temperature=float(tinker_topk.get('temperature', TINKER_TOPK_DEFAULT_TEMP)),
                mode=str(tinker_topk.get('mode', TINKER_TOPK_DEFAULT_MODE)),
                trainable_rows=getattr(model, '_lfm3_trainable_rows', None),
                mask=mask,
            )
            pos_w = weights > 0
            al_active = aligned_det & pos_w
            topk_acc['kl_loss'] = topk_acc.get('kl_loss', torch.zeros((), dtype=torch.float32, device=device)) + (
                kl_det * weights * aligned_det.float()
            ).sum()
            topk_acc['kl_weight_mass'] = topk_acc.get('kl_weight_mass', torch.zeros((), dtype=torch.float32, device=device)) + (
                weights * aligned_det.float()
            ).sum()
            topk_acc['aligned_tokens'] = topk_acc.get('aligned_tokens', torch.zeros((), dtype=torch.long, device=device)) + al_active.sum()
            topk_acc['on_policy_tokens'] = topk_acc.get('on_policy_tokens', torch.zeros((), dtype=torch.long, device=device)) + (al_active & on_pol_mask).sum()
            ce, entropy = tm_ce(
                model.lm_head.weight, h_rows, teacher,
                ambient['head'], ambient['temperature'],
                trainable_rows=getattr(model, '_lfm3_trainable_rows', None),
                teacher_trainable_rows=ambient.get('teacher_trainable_rows'), mask=mask,
            )
            non_on_pol_w = weights * (~on_pol_mask).float()
            ambient_acc['kl'] = ambient_acc.get('kl', torch.zeros((), dtype=torch.float32, device=device)) + ((ce.detach() - entropy) * non_on_pol_w).sum()
            ambient_acc['tm_nll'] = ambient_acc.get('tm_nll', torch.zeros((), dtype=torch.float32, device=device)) + (ce.detach() * non_on_pol_w).sum()
            sft_loss = distill_loss * weights
            if ambient.get('mode') == 'additive':
                ambient_acc['sft_nll'] = ambient_acc.get('sft_nll', torch.zeros((), dtype=torch.float32, device=device)) + sft_loss.detach().sum()
                tm_weight = float(ambient.get('weight', 1.0))
                return sft_loss + (tm_weight * ce * non_on_pol_w)
            return torch.where(on_pol_mask, sft_loss, ce * weights)

        if ambient is None:
            if use_static:
                positions, targets, weights, sampled, _, orig_m = lfm3_fast_train.pad_head_batch(
                    positions, targets, weights, sampled,
                )
            inv_pos = None
            if device.type == 'tpu' and pos_np is not None:
                inv_cpu = lfm3_fast_train.build_gather_inverse(
                    pos_np, int(h.shape[0]), padded_len=int(positions.shape[0]), orig_len=orig_m,
                )
                inv_pos = None if inv_cpu is None else inv_cpu.to(device)
            return targets_nll(model, h, positions, targets, sampled, student_top_p, mask, inv_pos=inv_pos) * weights
        teacher = torch.cat([ambient['rows'][index] for index in indices])
        if use_static:
            positions, targets, weights, sampled, teacher, orig_m = lfm3_fast_train.pad_head_batch(
                positions, targets, weights, sampled, extra_rows=teacher,
            )
        inv_pos = None
        if device.type == 'tpu' and pos_np is not None:
            inv_cpu = lfm3_fast_train.build_gather_inverse(
                pos_np, int(h.shape[0]), padded_len=int(positions.shape[0]), orig_len=orig_m,
            )
            inv_pos = None if inv_cpu is None else inv_cpu.to(device)
        ce, entropy = tm_ce(
            model.lm_head.weight, lfm3_fast_train.gather_rows(h, positions, inv_pos), teacher,
            ambient['head'], ambient['temperature'],
            trainable_rows=getattr(model, '_lfm3_trainable_rows', None),
            teacher_trainable_rows=ambient.get('teacher_trainable_rows'), mask=mask,
        )
        ambient_acc['kl'] = ambient_acc.get('kl', torch.zeros((), dtype=torch.float32, device=device)) + ((ce.detach() - entropy) * weights).sum()
        ambient_acc['tm_nll'] = ambient_acc.get('tm_nll', torch.zeros((), dtype=torch.float32, device=device)) + (ce.detach() * weights).sum()
        if ambient.get('mode') == 'additive':
            # Keep 1.0x SFT supervision on every unique batch (preventing 1-epoch + max_prior_exposures=1 from
            # permanently discarding 25% of unique data) while adding weighted TM to preserve exact Eq. 4 balance.
            sft_loss = targets_nll(model, h, positions, targets, sampled, student_top_p, mask, inv_pos=inv_pos) * weights
            ambient_acc['sft_nll'] = ambient_acc.get('sft_nll', torch.zeros((), dtype=torch.float32, device=device)) + sft_loss.detach().sum()
            tm_weight = float(ambient.get('weight', 1.0))
            return sft_loss + (tm_weight * ce * weights)
        return ce * weights
    if not fast:                     # the stock HF path: one chain per forward, no imports
        for index, chain in enumerate(chains):
            t = time.time()
            ids, positions, targets, weights, _, imports = row_inputs([chain], device, passthrough)
            if imports is not None:
                raise ValueError('imported Neuralese state needs the fast path (lfm3_fast_train)')
            h = forward(model, ids)
            t = mark('forward', t)
            nll = loss_of(h, positions, targets, weights, [index], sampled_mask_if_any([chain], device))
            (nll.sum() / denominator).backward()
            mark('loss_backward', t)
            total_nll_acc = total_nll_acc + nll.detach().sum()
            del h, nll
        if ambient is not None:
            for k, v in ambient_acc.items():
                ambient[k] = ambient.get(k, 0.) + float(v.item())
        if tinker_topk is not None:
            for k, v in topk_acc.items():
                tinker_topk[k] = tinker_topk.get(k, 0.) + (int(v.item()) if v.dtype == torch.long else float(v.item()))
        return float(total_nll_acc.item()), sum(len(chain['ids']) for chain in chains)
    nodes = step_tree(chains, share_prefix_tokens)
    cuda_ids = {}

    def ids_of(index, start, end):
        if index not in cuda_ids:
            cuda_ids[index] = torch.from_numpy(chains[index]['ids'].astype(np.int64)).to(device)
        return cuda_ids[index][start:end]

    def tokens(index, start):
        return len(chains[index]['ids']) - start + source_tokens(chains[index])

    clock = {'leaves': None, 'end': None}

    def leaf(items, run):
        nonlocal total_nll_acc
        if clock['leaves'] is None:
            clock['leaves'] = mark('prefix_forward', clock['start'])
        t = time.time()
        batch_chains = [chains[index] for index, _ in items]
        batch_starts = [start for _, start in items]
        ids, positions, targets, weights, lengths, imports = row_inputs(
            batch_chains, device, passthrough, starts=batch_starts)
        pos_np = row_positions_np(batch_chains, starts=batch_starts) if device.type == 'tpu' else None
        h = run(ids, lengths, imports, keep_padded=use_static)
        t = mark('forward', t)
        sampled = sampled_mask_if_any(batch_chains, device)
        nll = loss_of(h, positions, targets, weights, [index for index, _ in items], sampled, pos_np=pos_np)
        (nll.sum() / denominator).backward()
        if device.type == 'tpu':
            # Drain TorchTPU's async command/buffer queue per microbatch so 100+ microbatch steps with
            # 16k-token nucleus+masked chains never pile up in HBM or trip PJRT sync-flag halts.
            synchronize_device(device)
        clock['end'] = mark('loss_backward', t)
        total_nll_acc = total_nll_acc + nll.detach().sum()
    clock['start'] = time.time()
    lfm3_fast_train.run_prefix_tree(model, nodes, ids_of, leaf, tokens, pack_tokens or 1, activation_gb,
                                    mode=mode if share_prefix_tokens > 0 else 'levels', batch_tokens=tree_batch_tokens,
                                    retained_gb=retained_gb)
    if clock['end'] is not None:
        mark('prefix_backward', clock['end'])
    if ambient is not None:
        for k, v in ambient_acc.items():
            ambient[k] = ambient.get(k, 0.) + float(v.item())
    if tinker_topk is not None:
        for k, v in topk_acc.items():
            tinker_topk[k] = tinker_topk.get(k, 0.) + (int(v.item()) if v.dtype == torch.long else float(v.item()))
    return float(total_nll_acc.item()), lfm3_fast_train.tree_tokens(nodes, [tokens(i, 0) for i in range(len(chains))])


def ambient_teacher_rows_lora(learner: Lfm3Learner, chains, ref_bundles, ref_rows, pack_tokens, activation_gb,
                              share_prefix_tokens, passthrough=True, mode='levels', tree_batch_tokens=None,
                              retained_gb=None):
    """Frozen teacher hidden rows for an Ambient SFT Temperature Matching step using the learner's immutable
    reference view (zero 3.4 GB base weight copy, zero live weight swap)."""
    model = learner.model
    device = model.lm_head.weight.device
    rows = {}
    nodes = step_tree(chains, share_prefix_tokens)
    cuda_ids = {}

    def ids_of(index, start, end):
        if index not in cuda_ids:
            cuda_ids[index] = torch.from_numpy(chains[index]['ids'].astype(np.int64)).to(device)
        return cuda_ids[index][start:end]

    def tokens(index, start):
        return len(chains[index]['ids']) - start + source_tokens(chains[index])

    use_static = lfm3_fast_train._use_static_buckets(model, device.type, None)

    def leaf(items, run):
        ids, positions, _targets, _, lengths, imports = row_inputs(
            [chains[index] for index, _ in items], device, passthrough, starts=[start for _, start in items])
        h = run(ids, lengths, imports, keep_padded=use_static).index_select(0, positions).detach()
        if device.type == 'tpu':
            synchronize_device(device)
        counts = [chain_loss_tokens(chains[index]) for index, _ in items]
        for (index, _), part in zip(items, h.split(counts)):
            rows[index] = part

    with learner.reference_view(ref_bundles, ref_rows) as ref_kw, torch.no_grad():
        lfm3_fast_train.run_prefix_tree(
            model, nodes, ids_of, leaf, tokens, pack_tokens or 1, activation_gb,
            backward=False, mode=mode if share_prefix_tokens > 0 else 'levels',
            batch_tokens=tree_batch_tokens, retained_gb=retained_gb, **ref_kw.kwargs,
        )
    learner.zero_grad(set_to_none=True)
    return rows


def ambient_teacher_rows(model, forward, chains, live, teacher, restore, pack_tokens, activation_gb, share_prefix_tokens,
                         fast=True, passthrough=True, mode='levels', tree_batch_tokens=None, retained_gb=None):
    """Legacy helper kept for standalone unit tests (`test_ambient_sft.py`); production SFT uses ``ambient_teacher_rows_lora``."""
    device = model.lm_head.weight.device
    rows = {}
    with torch.no_grad():
        torch._foreach_copy_([live[name] for name in teacher], list(teacher.values()))
    try:
        if not fast:
            with torch.no_grad():
                for index, chain in enumerate(chains):
                    ids, positions, _, _, _, imports = row_inputs([chain], device, passthrough)
                    rows[index] = forward(model, ids)[positions].detach()
            return rows
        nodes = step_tree(chains, share_prefix_tokens)
        cuda_ids = {}

        def ids_of(index, start, end):
            if index not in cuda_ids:
                cuda_ids[index] = torch.from_numpy(chains[index]['ids'].astype(np.int64)).to(device)
            return cuda_ids[index][start:end]

        def tokens(index, start):
            return len(chains[index]['ids']) - start + source_tokens(chains[index])

        def leaf(items, run):
            ids, positions, targets, _, lengths, imports = row_inputs(
                [chains[index] for index, _ in items], device, passthrough, starts=[start for _, start in items])
            h = run(ids, lengths, imports)[positions].detach()
            counts = [chain_loss_tokens(chains[index]) for index, _ in items]
            for (index, _), part in zip(items, h.split(counts)):
                rows[index] = part
        with torch.enable_grad():
            lfm3_fast_train.run_prefix_tree(model, nodes, ids_of, leaf, tokens, pack_tokens or 1, activation_gb,
                                            backward=False, mode=mode if share_prefix_tokens > 0 else 'levels',
                                            batch_tokens=tree_batch_tokens, retained_gb=retained_gb)
        return rows
    finally:
        restore()
        for p in live.values():
            p.grad = None


def load_chain_bundle(path):
    with open(path, 'rb') as handle:
        return pickle.load(handle)


def load_chains(path):
    return load_chain_bundle(path)['chains']


def _filter_validation_token_chains(chains):
    """Filter validation token chains, excluding ``decision_objective`` and ``on_policy_only`` failure segments.

    Returns ``(eval_chains, stats)`` where ``eval_chains`` contains strictly non-``on_policy_only`` passing
    segments, falling back cleanly to all non-decision chains only if a val set has zero passing segments.
    """
    token_chains = [c for c in chains if not c.get('decision_objective')]
    filtered = []
    skipped_segments = 0
    skipped_chains = 0
    for c in token_chains:
        chain_on_pol = bool(c.get('on_policy_only', False))
        segs = list(c.get('segs') or ())
        if not segs:
            if chain_on_pol:
                skipped_chains += 1
            else:
                filtered.append(c)
            continue
        kept_segs = [
            seg for seg in segs
            if not bool((seg[2] if isinstance(seg[2], dict) else {}).get('on_policy_only', chain_on_pol))
        ]
        n_skipped = len(segs) - len(kept_segs)
        if n_skipped > 0:
            skipped_segments += n_skipped
        if not kept_segs:
            skipped_chains += 1
            continue
        if len(kept_segs) == len(segs) and not chain_on_pol:
            filtered.append(c)
        else:
            cleaned = {k: v for k, v in c.items() if k != 'on_policy_only'}
            cleaned['segs'] = kept_segs
            filtered.append(cleaned)
    fallback = bool(token_chains and not filtered)
    eval_chains = token_chains if fallback else filtered
    stats = {
        'val_skipped_on_policy_only': int(skipped_segments),
        'val_skipped_on_policy_only_chains': int(skipped_chains),
        'val_fallback_all_on_policy_only': fallback,
    }
    return eval_chains, stats


def validation_loss(model, forward, chains, pack_tokens=0, student_top_p=1., *, stats=None):
    """Weighted mean NLL over prebuilt validation chains (no gradient; packed rows on the fast path), under the
    training objective (``targets_nll``). Excludes decision-objective chains (scored separately by
    ``decision_validation``) and ``on_policy_only`` failure chains/segments (falling back cleanly only if a
    validation set has zero passing segments) so checkpoint selection never optimizes imitating failures."""
    device = model.lm_head.weight.device
    eval_chains, filter_stats = _filter_validation_token_chains(chains)
    if stats is not None:
        stats.update(filter_stats)
    total, mass = 0., 0.
    with torch.no_grad():
        for row in packed_rows(eval_chains, pack_tokens):
            ids, positions, targets, weights, lengths, imports = row_inputs(row, device)
            h = forward(model, ids, lengths, imports) if imports is not None or len(lengths) > 1 else forward(model, ids)
            nll = targets_nll(model, h, positions, targets, sampled_mask_if_any(row, device), student_top_p,
                              law_mask(row, model.lm_head.weight.shape[0]))
            total += (nll * weights).sum().item()
            mass += weights.sum().item()
    return total / max(mass, 1e-9)


def _evaluate_val_sets(model, forward, val_sets, pack_tokens=0, student_top_p=1.):
    """Evaluate all ``val_sets`` and return ``val_loss:<name>`` plus ``val_skipped_on_policy_only`` telemetry."""
    out = {}
    total_skipped = 0
    for name, c in val_sets.items():
        v_stats = {}
        out[f'val_loss:{name}'] = validation_loss(model, forward, c, pack_tokens, student_top_p, stats=v_stats)
        skipped = int(v_stats.get('val_skipped_on_policy_only', 0))
        if skipped > 0:
            total_skipped += skipped
            out[f'val_skipped_on_policy_only:{name}'] = skipped
            if v_stats.get('val_fallback_all_on_policy_only'):
                out[f'val_fallback_all_on_policy_only:{name}'] = True
    if total_skipped > 0:
        out['val_skipped_on_policy_only'] = total_skipped
    return out


def resumed_decision_objective(args, wanted, key='decision_objective'):
    """Whether this run trains the decision objective (``key`` 'decision_reasoning': a reasoned readout's reasoning
    tokens): ``wanted``, except that a ``--resume`` keeps the setting its learner state trained with (the objective
    changes decision chains' loss mass, so the step list a state's batch cursor indexes; a state saved before the
    setting existed trained without it)."""
    state_dir = Path(args.state_dir) if args.state_dir else Path(args.out_dir) / 'learner-state'
    if not (args.resume and (state_dir / 'learner_manifest.json').is_file()):
        return wanted
    saved = None
    if (state_dir / 'trainer_state.pt').is_file():
        saved = (torch.load(state_dir / 'trainer_state.pt', map_location='cpu', weights_only=False) or {}).get(key)
    saved = bool(saved)
    if saved != wanted:
        print(json.dumps({'event': 'decision objective kept from the resumed learner state', key: saved,
                          'state_dir': str(state_dir)}), flush=True)
    return saved


def resumed_ambient_mode(args, wanted):
    """The Ambient mode this run trains with: ``wanted``, except that a ``--resume`` keeps its learner state's mode (a
    state saved before ``ambient_mode`` was recorded trained with ``replace``: ddd97a765 made ``additive`` the default,
    which changes the objective a resumed round continues; review 2026-11-26)."""
    state_dir = Path(args.state_dir) if args.state_dir else Path(args.out_dir) / 'learner-state'
    if not (args.resume and (state_dir / 'learner_manifest.json').is_file()):
        return wanted
    saved = 'replace'
    if (state_dir / 'trainer_state.pt').is_file():
        saved = (torch.load(state_dir / 'trainer_state.pt', map_location='cpu', weights_only=False) or {}).get(
            'ambient_mode') or 'replace'
    if saved != wanted:
        print(json.dumps({'event': 'ambient mode kept from the resumed learner state', 'ambient_mode': saved,
                          'state_dir': str(state_dir)}), flush=True)
    return saved


def decision_validation(model, forward, val_sets, pack_tokens=0, activation_gb=0., passthrough=True):
    """Per validation set with decision chains: the mean decision log score and the share of decisions whose top
    option is the target (``decision_backward`` without backward)."""
    record = {}
    with torch.no_grad():
        for name, chains in val_sets.items():
            decided = [chain for chain in chains if chain.get('decision') is not None]
            if decided:
                _, _, report = decision_backward(model, forward, decided, 1., pack_tokens, activation_gb,
                                                 backward=False, passthrough=passthrough)
                record[f'val_decision_ce:{name}'] = report['ce'] / report['decisions']
                record[f'val_decision_accuracy:{name}'] = report['correct'] / report['decisions']
    return record


def parity(args):
    device = resolve_device(getattr(args, 'device', 'auto'))
    episodes = pickle.load(open(args.turns, 'rb'))['episodes']
    chains = [c for c in chains_of(episodes) if len(c['ids']) < args.max_tokens][:args.samples]
    model, _, _ = load_model(args.checkpoint, args.base, device=device, dtype=torch.bfloat16 if args.bf16_params else torch.float32)
    model.eval()
    diffs, nll = [], []
    for chain in chains:
        ids, positions, targets = chain_tensors(chain, device)
        with torch.no_grad(), autocast_context(device, bf16=not args.bf16_params):
            h = hidden(model, ids)
            value = -token_nll(model, h, positions, targets, mask=law_mask([chain], model.lm_head.weight.shape[0]))
        recorded = torch.from_numpy(np.concatenate([row['logp'] for _, _, row in chain['segs']])).to(device)
        diffs.append((value.float() - recorded))
        nll.append(-value.float().mean().item())
        d = diffs[-1]
        print(json.dumps({'tokens': len(ids), 'sampled': len(d), 'mean_abs': d.abs().mean().item(), 'mean_signed': d.mean().item(),
                          'p99_abs': d.abs().quantile(0.99).item(), 'nll_hf': nll[-1], 'nll_actor': -recorded.mean().item()}), flush=True)
    d = torch.cat(diffs)
    print(json.dumps({'parity_tokens': len(d), 'mean_abs': d.abs().mean().item(), 'mean_signed': d.mean().item(),
                      'frac_over_0.5': (d.abs() > 0.5).float().mean().item()}))


def train(args):
    run_started = time.time()
    # what the run trains on, recorded in the data registry before it is read (data no entry holds stops it here;
    # NATLANG_ALLOW_UNREGISTERED_DATA=1 opts out)
    from natlang_neuralese.common import data_registry
    data_registry.consume([args.chains or args.turns], run=data_registry.run_name('sft', args.out_dir),
                          how='SFT training chains' if args.chains else 'SFT training turns')
    if args.val_chains:
        data_registry.consume(args.val_chains, run=data_registry.run_name('sft', args.out_dir),
                              how='SFT validation chains')
    if not 0. < args.ambient_p_clean <= 1. or args.ambient_temperature <= 0.:
        raise SystemExit('--ambient-p-clean must be in (0, 1] and --ambient-temperature > 0')
    episodes = [] if args.chains else pickle.load(open(args.turns, 'rb'))['episodes']
    if args.max_per_task:
        # compute-bound (GB10: about 1k tokens/s of fwd+bwd at 10k context): the shortest verified episodes of each task
        by_task = collections.defaultdict(list)
        for episode in episodes:
            by_task[episode['task_id']].append((sum(len(c['ids']) for c in chains_of([episode])), episode['round'], episode['sample'], episode))
        episodes = [item[-1] for task in sorted(by_task) for item in sorted(by_task[task], key=lambda x: x[:3])[:args.max_per_task]]
    bundle = load_chain_bundle(args.chains) if args.chains else {}
    chains = bundle['chains'] if args.chains else chains_of(episodes)
    sidecar_path = getattr(args, 'tinker_topk_sidecar', None)
    if sidecar_path:
        sidecar_report = attach_tinker_topk_sidecar(chains, sidecar_path)
        print(json.dumps({'event': 'tinker_topk_sidecar_attached', **sidecar_report}), flush=True)
    has_topk_targets = chains_have_tinker_topk(chains)
    raw_topk_kl_weight = getattr(args, 'tinker_topk_kl_weight', None)
    topk_temp = float(getattr(args, 'tinker_topk_temp', TINKER_TOPK_DEFAULT_TEMP))
    topk_mode = str(getattr(args, 'tinker_topk_mode', TINKER_TOPK_DEFAULT_MODE))
    topk_ce_weight = getattr(args, 'tinker_topk_ce_weight', None)
    if topk_temp <= 0.0:
        raise SystemExit('--tinker-topk-temp must be > 0')
    if topk_mode not in TINKER_TOPK_VALID_MODES:
        raise SystemExit(f'--tinker-topk-mode must be one of {TINKER_TOPK_VALID_MODES}')
    if has_topk_targets:
        eff_topk_kl_weight = TINKER_TOPK_DEFAULT_KL_WEIGHT if raw_topk_kl_weight is None else float(raw_topk_kl_weight)
        if not 0.0 <= eff_topk_kl_weight <= 1.0:
            raise SystemExit('--tinker-topk-kl-weight must be in [0, 1]')
        tinker_topk_cfg = (
            {
                'kl_weight': eff_topk_kl_weight,
                'ce_weight': None if topk_ce_weight is None else float(topk_ce_weight),
                'temperature': topk_temp,
                'mode': topk_mode,
            }
            if eff_topk_kl_weight > 0.0
            else None
        )
        if tinker_topk_cfg is not None:
            print(json.dumps({'event': 'tinker_topk_distill_enabled', **tinker_topk_cfg}), flush=True)
    else:
        tinker_topk_cfg = None
    loss_tokens = sum(length for c in chains for _, length, _ in c['segs'])
    val_sets = {Path(path).stem: load_chains(path) for path in args.val_chains}
    student_top_p = args.student_top_p
    if args.context_masks == 'on':
        from transformers import AutoTokenizer
        tokenizer = AutoTokenizer.from_pretrained(args.base, trust_remote_code=False)
        second = args.second_close == 'context'
        print(json.dumps({'context_masks': context_masks(chains, tokenizer, second),
                          **{f'context_masks:{name}': context_masks(c, tokenizer, second) for name, c in val_sets.items()}}),
              flush=True)
    decision_on = resumed_decision_objective(args, not args.no_decision_objective)
    reasoning_on = resumed_decision_objective(args, not args.no_decision_reasoning, 'decision_reasoning')
    ambient_mode = resumed_ambient_mode(args, getattr(args, 'ambient_mode', AMBIENT_MODE))
    decisions = mark_decision_objective(chains, decision_on, reasoning_on)
    for vc in val_sets.values():
        mark_decision_objective(vc, decision_on, reasoning_on)
    print(json.dumps({'decision_objective': {'on': decision_on, 'chains': decisions, 'rule': DECISION_RULE,
                                             'mass_per_decision': DECISION_MASS,
                                             'reasoning': {'on': reasoning_on,
                                                           'reasoned': sum(c['decision'].get('reasoning_span') is not None
                                                                           for c in chains if c.get('decision') is not None),
                                                           'trained': sum(bool(c.get('decision_reasoning')) for c in chains),
                                                           'target_tokens': int(sum(c.get('decision_reasoning', 0)
                                                                                    for c in chains))},
                                             'options': int(sum(len(c['decision']['options']) for c in chains
                                                                if c.get('decision') is not None)),
                                             'forward_tokens': int(sum(decision_tokens(c) for c in chains
                                                                       if c.get('decision_objective'))),
                                             **{f'val:{name}': sum(c.get('decision') is not None for c in v)
                                                for name, v in val_sets.items()}}}), flush=True)
    print(json.dumps({'episodes': len(episodes), 'sequences': len(chains), 'sequence_tokens': int(sum(len(c['ids']) for c in chains)),
                      'loss_tokens': int(loss_tokens), 'epochs': args.epochs}), flush=True)
    order = 'stratified' if args.batch_order == 'auto' else args.batch_order
    steps = step_groups(chains, args.epochs, args.batch_loss_tokens, args.seed, order == 'grouped',
                        stratified=order == 'stratified')
    total = len(steps)
    if args.max_steps:
        steps = steps[:args.max_steps]
    minimum = bundle.get('minimum_open_goal_share')
    if minimum is not None and args.open_goal_mix_check == 'on':
        if type(minimum) not in (float, int) or not 0. <= minimum <= 1.:
            raise SystemExit('Invalid minimum open user goal share in the training chains')
        scope = bundle.get('open_goal_scope')
        if scope not in (None, *OPEN_GOAL_SCOPES):
            raise SystemExit(f'Invalid open user goal scope in the training chains: {scope!r}')
        report = open_goal_exposure((chains[index] for step in steps for index in step), scope)
        print(json.dumps({'planned_open_user_goals': check_open_goal_exposure(report, minimum)}), flush=True)
        depths = open_goal_depth_report(chains[index] for step in steps for index in step)
        print(json.dumps({'planned_open_user_goal_depths': depths}), flush=True)

    from natlang_neuralese.common.hashing import sha256_file_hex_cached
    source_sha = sha256_file_hex_cached(Path(args.checkpoint))
    chains_sha = sha256_file_hex_cached(Path(args.chains)) if args.chains else None
    spec = AdapterSpec.for_sft(
        rank=args.lora_rank,
        alpha=args.lora_alpha,
        trainable_rows=not args.no_trainable_rows,
        gate_rank=args.gate_rank,
    )
    device = resolve_device(getattr(args, 'device', 'auto'))
    learner = Lfm3Learner.from_checkpoint(
        args.checkpoint, args.base, spec, device=device, dtype=torch.bfloat16,
        compile_layers=not args.no_compile, fp8_base=False if args.no_fp8_base else None,
        seed=args.seed, base_weights_sha256=source_sha, marker_init=args.marker_init,
        static_buckets=getattr(args, 'static_buckets', None),
    )
    model, state = learner.model, learner.state
    if learner.marker_init:
        print(json.dumps({'event': 'role-marker rows initialised from text', **learner.marker_init}), flush=True)
    model.train()
    forward = lfm3_fast_train.hidden
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    state_dir = Path(args.state_dir) if args.state_dir else out_dir / 'learner-state'
    compiler_hook = None
    if getattr(args, 'compiler_joint', False):
        subspace_k = int(getattr(args, 'compiler_subspace_components', 0))
        if subspace_k > 0 and not bool(getattr(args, 'allow_unused_compiler_subspace', False)):
            raise SystemExit(
                f'--compiler-joint with --compiler-subspace-components {subspace_k} is unsupported: '
                'GeneralPromptBottleneck trains embedding compression only and does not apply adapter subspace '
                'coefficients in forward (use run_t2.py --subspace-components K for subspace adapter training, '
                'pass --compiler-subspace-components 0, or --allow-unused-compiler-subspace to opt out).'
            )
        from transformers import AutoTokenizer
        from natlang_neuralese.compiler.general_train_hook import GeneralCompilerHook, GeneralCompilerHookConfig
        hook_tok = AutoTokenizer.from_pretrained(args.base, trust_remote_code=False)
        enable_cmp, cmp_detect = resolve_compiler_joint_enable(
            args,
            chains,
            tokenizer=hook_tok,
            state_dir=state_dir,
            resume=bool(getattr(args, 'resume', False)),
            explicit_cli=bool(getattr(args, '_compiler_joint_explicit', False)),
        )
        if enable_cmp:
            hook_cfg = GeneralCompilerHookConfig(
                hidden_dim=int(model.config.hidden_size),
                compressed_tokens=int(getattr(args, 'compiler_compressed_tokens', 16)),
                subspace_components=subspace_k,
                site_drop_prob=float(getattr(args, 'compiler_site_drop', 0.25)),
                lr=float(getattr(args, 'compiler_lr', 2e-4)),
                use_positional_encoding=bool(getattr(args, 'compiler_positional_encoding', True)),
                compress_body_only=bool(getattr(args, 'compiler_compress_body_only', True)),
                max_compiled_chains_per_step=int(getattr(args, 'compiler_max_chains_per_step', 8)),
            )
            compiler_hook = GeneralCompilerHook(hook_cfg, hook_tok, device=model.lm_head.weight.device, seed=args.seed)
            print(json.dumps({'event': 'compiler_joint_enabled', **cmp_detect}), flush=True)
        else:
            print(json.dumps({'event': 'compiler_joint_auto_skipped', **cmp_detect}), flush=True)
    pack_tokens = args.pack_tokens if args.pack_tokens >= 0 else resident_tokens(model, args.activation_gb)
    ref_bundles, ref_rows = learner.snapshot_reference()
    override_ids = learner.trainable_rows.override_ids if learner.trainable_rows is not None else ()
    token_override_lr_scale, override_target_counts, override_auto_zeroed = resolve_token_override_lr_scale(
        args.token_override_lr_scale, chains, override_ids,
    )
    if override_auto_zeroed:
        print(json.dumps({
            'event': 'token_override_lr_scale_auto_zeroed',
            'reason': '0 positive target tokens among token_override_ids in training chains',
            'token_override_ids': list(override_ids),
            'positive_target_counts': override_target_counts,
            'marker_lr_scale': float(args.row_lr_scale),
            'token_override_lr_scale': token_override_lr_scale,
        }), flush=True)
    optimizer = learner.build_optimizer(lr=args.lr, betas=(0.9, 0.95), eps=1e-8, weight_decay=args.weight_decay,
                                        row_lr_scale=args.row_lr_scale,
                                        token_override_lr_scale=token_override_lr_scale)
    parameters = learner.trainable_parameters()

    start_step = 0
    trainer_state = None
    trained_rounds: list[str] = []
    round_id = getattr(args, 'round_id', None)
    if args.resume and (state_dir / 'learner_manifest.json').is_file():
        restored = load_learner_state(state_dir, learner, optimizer, verify_base_sha=source_sha)
        trained_rounds = list(restored.get('trained_rounds') or ())
        if round_id and round_id in trained_rounds:
            print(json.dumps({'event': 'round already trained (dedup ledger)', 'round_id': round_id,
                              'trained_rounds': trained_rounds}), flush=True)
            return
        # the state's batch cursor indexes this run's step list: a state of other chains or another schedule (epochs,
        # loss tokens per step, seed, order) would resume at a wrong step of a different list
        saved_chains = restored['manifest'].get('data_manifest_sha256')
        if saved_chains and saved_chains != chains_sha:
            raise SystemExit(f'--resume: {state_dir} trained chains {saved_chains}, not {chains_sha}')
        saved_total = (restored.get('batch_cursor') or {}).get('total_steps')
        saved_schedule = (restored.get('trainer_state') or {}).get('schedule') or {}
        if saved_total is not None and int(saved_total) != total and not saved_schedule.get('replanned'):
            raise SystemExit(f'--resume: {state_dir} has a {saved_total}-step schedule, these arguments make {total} '
                             '(--epochs/--batch-loss-tokens/--seed/--batch-order must match the run it resumes)')
        start_step = int((restored.get('batch_cursor') or {}).get('next_step', restored['manifest']['learner_step']))
        if restored['ref_bundles'] or restored['ref_rows'] is not None:
            ref_bundles, ref_rows = restored['ref_bundles'], restored['ref_rows']
        trainer_state = restored.get('trainer_state') or {}
        # the --hours replan cut the schedule: the resume trains the same cut schedule with the same cosine
        schedule = trainer_state.get('schedule')
        if schedule:
            total = int(schedule['total'])
            del steps[int(schedule['steps']):]
        if args.resume and compiler_hook is not None:
            cmp_meta = (trainer_state or {}).get('compiler_hook')
            allow_fresh = bool(getattr(args, 'allow_fresh_compiler_on_resume', False))
            if isinstance(cmp_meta, dict) and cmp_meta.get('filename'):
                cmp_path = state_dir / str(cmp_meta['filename'])
                try:
                    compiler_hook.load(
                        cmp_path,
                        expected_step=start_step,
                        expected_sha256=cmp_meta.get('sha256'),
                    )
                except (FileNotFoundError, ValueError) as exc:
                    raise SystemExit(f'--resume --compiler-joint failed integrity check: {exc}') from exc
            elif (state_dir / 'compiler-hook-state.pt').is_file():
                try:
                    compiler_hook.load(state_dir / 'compiler-hook-state.pt', expected_step=start_step)
                except (FileNotFoundError, ValueError) as exc:
                    raise SystemExit(f'--resume --compiler-joint failed integrity check: {exc}') from exc
            elif not allow_fresh:
                raise SystemExit(
                    f'--resume --compiler-joint: {state_dir} has no matching compiler-hook-state.pt at step {start_step} '
                    '(refusing to mix a fresh compiler with a resumed learner; pass --allow-fresh-compiler-on-resume to opt out)'
                )
        print(json.dumps({'resumed_from': str(state_dir), 'start_step': start_step,
                          'effective_policy_sha256': learner.effective_policy_sha256(source_sha)}), flush=True)

    share_prefix_tokens, tree_mode = prefix_tree_settings(args)
    if device.type == 'tpu' and tree_mode == 'levels':
        # On TPU, static-bucketed packed sequences avoid ragged Past caches and XLA recompilations.
        share_prefix_tokens, tree_mode = 0, 'levels'
    importing = sum(1 for chain in chains if chain.get('imports'))
    adapter = sorted(k for k in state['interface_state'] if k.startswith('adapter.'))
    if importing and adapter:
        raise SystemExit(f'{importing} chains import Neuralese state: needs a checkpoint without a '
                         f'producer adapter (has {adapter})')
    print(json.dumps({'optimizer_steps': total, 'start_step': start_step, 'lr': args.lr,
                      'batch_loss_tokens': args.batch_loss_tokens, 'pack_tokens': pack_tokens,
                      'activation_gib': args.activation_gb,
                      'share_prefix_tokens': share_prefix_tokens, 'prefix_tree_mode': tree_mode, 'batch_order': order,
                      'learner': learner.parameter_summary(),
                      'ambient': {'p_clean': args.ambient_p_clean, 'temperature': args.ambient_temperature}}),
          flush=True)
    log = open(out_dir / 'train.jsonl', 'a')
    if val_sets and start_step == 0:
        model.eval()
        record = {'step': 0, **_evaluate_val_sets(model, forward, val_sets, pack_tokens, student_top_p),
                  **decision_validation(model, forward, val_sets, pack_tokens, args.activation_gb,
                                        passthrough=not args.no_neuralese_passthrough)}
        model.train()
        print(json.dumps(record), flush=True)
        log.write(json.dumps(record) + '\n')
    started = time.time()
    last_state_save = started
    forward_tokens = 0
    phase = collections.Counter()
    compile_health = lfm3_fast_train.CompileHealthTracker()
    oom_plan = OOMRetryPlan(pack_tokens=pack_tokens or 1, activation_gib=float(args.activation_gb))
    best = None
    if trainer_state:
        if trainer_state.get('oom_plan'):
            oom_plan = OOMRetryPlan.from_dict(trainer_state['oom_plan'])   # a shrunk plan stays shrunk
        best = trainer_state.get('best')                                   # --keep-best-val's earlier best
    if args.keep_best_val and start_step == 0:
        if not val_sets or f'val_loss:{args.keep_best_val}' not in record:
            raise SystemExit(f'--keep-best-val {args.keep_best_val}: no such --val-chains set')
        best = {'loss': record[f'val_loss:{args.keep_best_val}'], 'step': 0,
                'leaves': {name: t.detach().cpu().clone() for name, t in learner.named_trainable_tensors().items()}}

    peak_by_phase = {}

    def mark(name, since):
        synchronize_device(device)
        now = time.time()
        phase[name] += now - since
        # the accelerator peak of the phase that just ended (each mark starts a new peak window)
        peak = peak_memory_allocated_gib(device)
        peak_by_phase[name] = round(max(peak_by_phase.get(name, 0.), peak), 2)
        reset_peak_memory_stats(device)
        return now

    def save_state_now(next_step_idx: int, *, mark_round_done: bool = False):
        nonlocal last_state_save
        t_save = time.time()
        rounds_now = list(trained_rounds)
        if mark_round_done and round_id and round_id not in rounds_now:
            rounds_now.append(round_id)
        compiler_meta = None
        extra_state_files = None
        tmp_cmp_path = None
        if compiler_hook is not None:
            # Stage the sidecar outside state_dir and pass it via extra_files so save_learner_state
            # copies it into its staging directory BEFORE the atomic os.replace(stage, state_dir).
            # Writing directly into state_dir before save_learner_state gets rotated away into .prev!
            cmp_filename = 'compiler-hook-state.pt'
            tmp_cmp_path = state_dir.parent / f'.{state_dir.name}.{cmp_filename}.staging'
            cmp_sha = compiler_hook.save(tmp_cmp_path, step=next_step_idx)
            compiler_meta = {'filename': cmp_filename, 'step': int(next_step_idx), 'sha256': cmp_sha}
            extra_state_files = {cmp_filename: tmp_cmp_path}
        try:
            save_learner_state(
                state_dir, learner, optimizer, learner_step=next_step_idx,
                source_checkpoint_id=str(args.checkpoint), source_step=int(state['step']),
                base_weights_sha256=source_sha, objective_version='sft_ambient_v1',
                optimizer_config={'lr': args.lr, 'betas': [0.9, 0.95], 'eps': 1e-8, 'weight_decay': args.weight_decay,
                                  'clip': args.clip, 'warmup': args.warmup, 'min_lr_fraction': args.min_lr_fraction,
                                  'marker_lr_scale': float(args.row_lr_scale),
                                  'token_override_lr_scale': float(token_override_lr_scale),
                                  'token_override_auto_zeroed': bool(override_auto_zeroed)},
                ambient_state={'seed': args.seed, 'step': next_step_idx, 'p_clean': args.ambient_p_clean,
                               'temperature': args.ambient_temperature},
                data_manifest_sha256=chains_sha,
                batch_cursor={'next_step': next_step_idx, 'total_steps': total},
                trained_rounds=rounds_now,
                ref_bundles=ref_bundles, ref_rows=ref_rows,
                trainer_state={'oom_plan': oom_plan.to_dict(), 'best': best, 'decision_objective': decision_on,
                               'decision_reasoning': reasoning_on, 'ambient_mode': ambient_mode,
                               **({'compiler_hook': compiler_meta} if compiler_meta is not None else {}),
                               'schedule': {'total': total, 'steps': len(steps), 'replanned': replanned}},
                extra_files=extra_state_files,
            )
        finally:
            if tmp_cmp_path is not None:
                tmp_cmp_path.unlink(missing_ok=True)
        last_state_save = time.time()
        phase['state_save'] += last_state_save - t_save

    replanned = bool((trainer_state or {}).get('schedule', {}).get('replanned'))
    completed_step = start_step
    stopped_early = False
    step = start_step
    while step < len(steps):
        group = steps[step]
        if args.stop_file and Path(args.stop_file).exists():
            save_state_now(step)
            print(json.dumps({'stopped_by': args.stop_file, 'at_step': step}), flush=True)
            stopped_early = True
            break
        fraction = step / max(1, total - 1)
        scale = min(1., (step + 1) / max(1, args.warmup)) * (args.min_lr_fraction + (1 - args.min_lr_fraction) * 0.5 * (1 + math.cos(math.pi * fraction)))
        for g in optimizer.param_groups:
            g['lr'] = args.lr * scale * g.get('lr_scale', 1.0)
        denominator = sum(chain_mass(chains[i]) for i in group)
        step_started = time.time()
        reset_peak_memory_stats(device)
        peak_by_phase.clear()
        # decision chains take the decision objective in every step (``decision_backward``); the rest the step's
        # token loss (plain SFT or Temperature Matching)
        step_decisions = [chains[i] for i in group if chains[i].get('decision_objective')]
        step_chains = [chains[i] for i in group if not chains[i].get('decision_objective')]
        is_clean = ambient_clean(args.seed, step, args.ambient_p_clean)

        compiler_step_report = None
        compiler_entry_rng = compiler_hook.snapshot_rng() if compiler_hook is not None else None

        def _on_oom_retry(_plan, _attempt, _err):
            if compiler_hook is not None:
                compiler_hook.zero_grad()
                compiler_hook.restore_rng(compiler_entry_rng)

        def run_step_body(cur_pack_tokens, cur_act_gib):
            nonlocal compiler_step_report
            if compiler_hook is not None:
                compiler_hook.zero_grad()
                compiler_hook.restore_rng(compiler_entry_rng)
            ambient, decided = None, (0., 0, {'decisions': 0, 'ce': 0., 'margin': 0., 'brier': 0., 'correct': 0,
                                              'reasoning_tokens': 0, 'reasoning_nll': 0.})
            topk_step = dict(tinker_topk_cfg) if tinker_topk_cfg is not None else None
            if step_decisions:
                decided = decision_backward(
                    model, forward, step_decisions, denominator, cur_pack_tokens, cur_act_gib,
                    mark=mark, student_top_p=student_top_p,
                    passthrough=not args.no_neuralese_passthrough,
                    margin_weight=getattr(args, 'decision_margin_weight', 0.25),
                    margin_target=getattr(args, 'decision_margin_target', 2.0),
                    brier_weight=getattr(args, 'decision_brier_weight', 0.10),
                )
            if not step_chains:
                return decided[0], decided[1], ambient, decided[2], topk_step
            active_chains = step_chains
            compiled_nll, compiled_toks = 0.0, 0
            if compiler_hook is not None:
                cmp_supports_imports = (
                    (not args.no_neuralese_passthrough)
                    and hasattr(getattr(model, 'model', None), 'layers')
                    and hasattr(getattr(model, 'model', None), 'embedding_norm')
                )
                active_chains, compiled_items, part_counts = compiler_hook.partition_step_chains(
                    step_chains, supports_imports=cmp_supports_imports,
                )
                if compiled_items:
                    t_cmp = time.time()
                    compiled_nll, compiled_toks, cmp_summary = compiler_hook.backward_compiled_items(
                        model,
                        compiled_items,
                        denominator,
                        passthrough=not args.no_neuralese_passthrough,
                        adapters=learner.bundles,
                        trainable_rows=learner.trainable_rows,
                        activation_gib=cur_act_gib,
                    )
                    mark('compiler_joint', t_cmp)
                    compiler_step_report = {
                        **part_counts,
                        **cmp_summary,
                        'skipped_on_policy_only': (
                            int(part_counts.get('skipped_on_policy_only', 0))
                            + int(cmp_summary.get('skipped_on_policy_only', 0))
                        ),
                    }
                else:
                    compiler_step_report = {**part_counts, 'tokens_saved': 0.0, 'mean_compression_ratio': 1.0}
            total_nll_val, computed_val = 0.0, 0
            if active_chains:
                if not is_clean:
                    t_amb = time.time()
                    rows = ambient_teacher_rows_lora(
                        learner, active_chains, ref_bundles, ref_rows, cur_pack_tokens, cur_act_gib,
                        share_prefix_tokens, passthrough=not args.no_neuralese_passthrough, mode=tree_mode,
                        tree_batch_tokens=args.tree_batch_tokens, retained_gb=args.prefix_retained_gb,
                    )
                    mark('ambient_teacher', t_amb)
                    ambient = {'temperature': args.ambient_temperature, 'head': model.lm_head.weight,
                               'teacher_trainable_rows': ref_rows, 'rows': rows,
                               'mode': ambient_mode,
                               'weight': (1.0 / args.ambient_p_clean) if ambient_mode == 'additive' else 1.0}
                use_fast_step = not bool(getattr(args, 'stock_model', False))
                step_forward = forward if use_fast_step else hidden
                total_nll_val, computed_val = step_backward(
                    model, step_forward, active_chains, denominator, cur_pack_tokens, cur_act_gib, share_prefix_tokens,
                    fast=use_fast_step, mark=mark, passthrough=not args.no_neuralese_passthrough, mode=tree_mode,
                    tree_batch_tokens=args.tree_batch_tokens, retained_gb=args.prefix_retained_gb,
                    student_top_p=student_top_p, ambient=ambient, tinker_topk=topk_step,
                )
            if ambient is not None:
                ambient['decision_nll'] = decided[0] + compiled_nll      # the additive log line adds it to the SFT part
            return total_nll_val + compiled_nll + decided[0], computed_val + compiled_toks + decided[1], ambient, decided[2], topk_step

        total_nll, computed, ambient, decided, topk_step = run_step_with_oom_retry(
            run_step_body, learner, oom_plan, on_retry=_on_oom_retry,
        )
        forward_tokens += computed
        t = time.time()
        norm = torch.nn.utils.clip_grad_norm_(parameters, args.clip).item()
        fam_grads = learner.family_grad_norms()
        optimizer.step()
        optimizer.zero_grad(set_to_none=True)
        if compiler_hook is not None:
            cmp_gnorm = compiler_hook.step_optimizer(lr_scale=scale, clip=args.clip)
            if compiler_step_report is not None:
                compiler_step_report['grad_norm'] = round(cmp_gnorm, 4)
        mark('optimizer', t)
        completed_step = step + 1
        step_s = time.time() - step_started
        chain_denom = sum(chain_mass(c) for c in step_chains) if step_chains else denominator
        if ambient is None:
            logged_loss = total_nll / denominator
            loss_kind = 'sft'
            ambient_fields = {}
        elif ambient.get('mode') == 'additive':
            # ``decided`` is the decision report dict here (run_step_body's 4th value): ``decided[0]`` raised KeyError
            # on the first non-clean step of every additive round (aei1 r0014 2026-11-26)
            logged_loss = (ambient.get('sft_nll', 0.) + ambient.get('decision_nll', 0.)) / denominator
            loss_kind = 'sft+tm'
            ambient_fields = {'tm_kl': ambient.get('kl', 0.) / max(1e-9, chain_denom),
                              'tm_loss': ambient.get('tm_nll', 0.) / max(1e-9, chain_denom)}
        else:
            logged_loss = total_nll / denominator
            loss_kind = 'tm'
            ambient_fields = {'tm_kl': ambient.get('kl', 0.) / max(1e-9, chain_denom)}
        topk_fields = {}
        if topk_step is not None:
            aligned_cnt = int(topk_step.get('aligned_tokens', 0))
            kl_mass = float(topk_step.get('kl_weight_mass', 0.0))
            topk_fields['topk_aligned_tokens'] = aligned_cnt
            topk_fields['topk_kl_loss'] = float(topk_step.get('kl_loss', 0.0)) / max(1e-9, kl_mass) if kl_mass > 0.0 else 0.0
            on_pol_cnt = int(topk_step.get('on_policy_tokens', 0))
            if on_pol_cnt > 0:
                topk_fields['topk_on_policy_tokens'] = on_pol_cnt
        record = {'step': completed_step, 'of': total, 'loss': logged_loss, 'lr': args.lr * scale,
                  'marker_lr_scale': float(args.row_lr_scale),
                  'token_override_lr_scale': float(token_override_lr_scale),
                  'grad_norm': norm, 'family_grad_norms': fam_grads,
                  'loss_kind': loss_kind,
                  **ambient_fields,
                  **topk_fields,
                  **({'decisions': decided['decisions'], 'decision_ce': decided['ce'] / decided['decisions'],
                      'decision_accuracy': decided['correct'] / decided['decisions'],
                      'decision_loss_share': DECISION_MASS * decided['ce'] / max(1e-9, total_nll)}
                     if decided['decisions'] else {}),
                  **({'decision_reasoning_tokens': decided['reasoning_tokens'],
                      'decision_reasoning_nll': decided['reasoning_nll'] / decided['reasoning_tokens']}
                     if decided['reasoning_tokens'] else {}),
                  'sequences': len(group), 'loss_tokens': denominator, 'elapsed_s': round(time.time() - started, 1),
                  'chain_tokens': int(sum(len(chains[i]['ids']) for i in group)), 'computed_tokens': computed,
                  'forward_tokens_per_s': round(forward_tokens / max(1e-6, time.time() - started)),
                  'step_seconds': round(step_s, 1),
                  'phase_seconds': {k: round(v, 1) for k, v in phase.items()},
                  'cuda_peak_gib': round(max([peak_memory_allocated_gib(device), *peak_by_phase.values()]), 1),
                  'device': str(device),
                  'cuda_peak_by_phase_gb': dict(peak_by_phase),
                  'oom_plan': {'pack_tokens': oom_plan.pack_tokens, 'activation_gib': oom_plan.activation_gib},
                  'oom_retries': oom_plan.retries,
                  **({'compiler_joint': compiler_step_report} if compiler_step_report is not None else {}),
                  'compile_health': compile_health.record_step(step_s, is_warmup=(step == start_step))}
        if args.state_save_minutes > 0 and (time.time() - last_state_save) >= args.state_save_minutes * 60:
            save_state_now(completed_step)
            record['saved_state_step'] = completed_step
        if val_sets and (completed_step % args.val_every == 0 or completed_step == len(steps)):
            model.eval()
            record.update(_evaluate_val_sets(model, forward, val_sets, oom_plan.pack_tokens, student_top_p))
            record.update(decision_validation(model, forward, val_sets, oom_plan.pack_tokens, oom_plan.activation_gib,
                                              passthrough=not args.no_neuralese_passthrough))
            model.train()
            if args.keep_best_val:
                current = record[f'val_loss:{args.keep_best_val}']
                if best is None or current < best['loss']:
                    best = {'loss': current, 'step': completed_step,
                            'leaves': {name: t.detach().cpu().clone() for name, t in learner.named_trainable_tensors().items()}}
                    if args.save_best:
                        exported = export_merged_checkpoint(learner, state, out_dir / 'checkpoint.pt',
                                                            source_sha256=source_sha, learner_step=completed_step)
                        record['saved_best'] = {'step': completed_step, 'val_loss': current,
                                                'checkpoint_sha256': exported['checkpoint_sha256']}
                record['best_val'] = {'loss': best['loss'], 'step': best['step']}
        if args.hours and completed_step == args.replan_step and completed_step < len(steps):
            rate = forward_tokens / max(1e-6, time.time() - started)
            left = args.hours * 3600 - (time.time() - run_started) - args.reserve_minutes * 60
            mean = np.mean([sum(len(chains[i]['ids']) for i in g) for g in steps[completed_step:]])
            fit = completed_step + max(0, int(left * rate / mean))
            if fit < len(steps):
                del steps[fit:]
                total = fit
                replanned = True
            record['replanned_steps'] = total
        print(json.dumps(record), flush=True)
        log.write(json.dumps(record) + '\n')
        log.flush()
        step += 1
    save_state_now(completed_step)
    if stopped_round(stopped_early, round_id):
        return
    if args.max_steps and not args.checkpoint_at_max_steps:
        return
    out_path = out_dir / 'checkpoint.pt'
    export_step = completed_step
    if best is not None:
        with torch.no_grad():
            for name, leaf in learner.named_trainable_tensors().items():
                if name in best['leaves']:
                    leaf.copy_(best['leaves'][name].to(device=leaf.device, dtype=leaf.dtype))
            if learner.trainable_rows is not None and 'trainable_rows.rows' in best['leaves']:
                if not all(k in best['leaves'] for k in learner.trainable_rows.named_leaves()):
                    learner.trainable_rows.copy_rows_(best['leaves']['trainable_rows.rows'])
        export_step = best['step']
        print(json.dumps({'kept_best_val': {'loss': best['loss'], 'step': best['step']}}), flush=True)

    def factors():
        from natlang_neuralese.train.learner_state import export_adapter_factors
        info = export_adapter_factors(learner, args.export_factors_dir, base_checkpoint_sha256=source_sha,
                                      learner_step=export_step, round_id=round_id,
                                      source_checkpoint_id=str(args.checkpoint), objective_version='sft_ambient_v1')
        print(json.dumps({'adapter_factors': info}), flush=True)

    def checkpoint():
        exported = export_merged_checkpoint(learner, state, out_path, source_sha256=source_sha, learner_step=export_step)
        print(json.dumps({'checkpoint': str(out_path), **exported}), flush=True)

    export_round(factors=factors if args.export_factors_dir else None, checkpoint=checkpoint,
                 factors_only=args.factors_only, round_id=None if stopped_early else round_id,
                 mark_trained=lambda: save_state_now(completed_step, mark_round_done=True))
    if not (args.export_factors_dir and args.factors_only) and out_path.is_file():
        dh_report = maybe_train_decision_head_for_checkpoint(
            out_path,
            args.base,
            decision_rows_path=getattr(args, 'decision_rows', None),
            chains_path=getattr(args, 'chains', None),
            out_dir=out_dir / 'decision-head',
            enabled=bool(getattr(args, 'train_decision_head', True)),
        )
        print(json.dumps({'event': 'decision_head_post_sft', **dh_report}), flush=True)


def detect_compiler_joint_eligibility(
    chains,
    tokenizer,
    *,
    min_header_tokens: int = 24,
    compress_body_only: bool = True,
    sample_limit: int = 256,
) -> dict:
    """Auto-detect whether training ``chains`` contain compressible Natlang call-site headers for ``--compiler-joint``."""
    from natlang_neuralese.compiler.general_train_hook import chain_has_on_policy_only, detect_header_span_and_split

    scanned = 0
    matched = 0
    for chain in chains:
        if chain.get('decision_objective') or chain_has_on_policy_only(chain):
            continue
        ids = chain.get('ids')
        if ids is None:
            continue
        scanned += 1
        detected = detect_header_span_and_split(
            ids,
            tokenizer,
            min_header_tokens=int(min_header_tokens),
            compress_body_only=bool(compress_body_only),
        )
        if detected is not None:
            span = detected[0]
            first_seg = min((int(s) for s, _, _ in chain.get('segs') or ()), default=0)
            if first_seg > span[1]:
                matched += 1
        if sample_limit > 0 and scanned >= int(sample_limit):
            break
    return {
        'eligible': bool(matched > 0),
        'matched_chains': int(matched),
        'scanned_chains': int(scanned),
        'min_header_tokens': int(min_header_tokens),
    }


def resolve_compiler_joint_enable(
    args,
    chains,
    *,
    tokenizer,
    state_dir: Path | None = None,
    resume: bool = False,
    explicit_cli: bool = False,
) -> tuple[bool, dict]:
    """Safely decide whether to activate ``GeneralCompilerHook`` without breaking warm-start resumes or headerless runs.

    - ``--no-compiler-joint`` always disables.
    - When resuming a legacy learner state that has no ``compiler-hook-state.pt``, default-on mode cleanly skips
      initializing a fresh compiler hook (preserving warm-start compatibility), while an explicit ``--compiler-joint``
      retains the strict fail-closed resume integrity check.
    - On fresh runs, auto-detects repeated Natlang call-site headers so headerless corpora skip with zero overhead.
    """
    if not bool(getattr(args, 'compiler_joint', False)):
        return False, {'reason': 'disabled_by_flag', 'eligible': False}

    if resume and state_dir is not None:
        manifest_path = Path(state_dir) / 'learner_manifest.json'
        if manifest_path.is_file():
            has_sidecar = (Path(state_dir) / 'compiler-hook-state.pt').is_file()
            if not has_sidecar:
                try:
                    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
                    tstate = manifest.get('trainer_state') or {}
                    has_sidecar = isinstance(tstate.get('compiler_hook'), dict) and bool(tstate['compiler_hook'].get('filename'))
                except Exception:
                    has_sidecar = False
            allow_fresh = bool(getattr(args, 'allow_fresh_compiler_on_resume', False))
            if not has_sidecar and not explicit_cli and not allow_fresh:
                return False, {
                    'reason': 'legacy_resume_without_compiler_sidecar',
                    'state_dir': str(state_dir),
                    'eligible': False,
                }

    eligibility = detect_compiler_joint_eligibility(
        chains,
        tokenizer,
        min_header_tokens=24,
        compress_body_only=bool(getattr(args, 'compiler_compress_body_only', True)),
    )
    if not eligibility['eligible'] and not explicit_cli:
        return False, {'reason': 'no_compressible_headers', **eligibility}
    return True, {'reason': 'enabled', **eligibility}


_DEFAULT_DECISION_ROW_FILENAMES = (
    'decision-rows.jsonl',
    'decisions.jsonl',
    'decision_rows.jsonl',
)


def maybe_train_decision_head_for_checkpoint(
    checkpoint_path: str | Path,
    base_path: str | Path,
    *,
    decision_rows_path: str | Path | None = None,
    chains_path: str | Path | None = None,
    out_dir: str | Path | None = None,
    cal_jsonl: str | Path | None = None,
    min_rows: int = 8,
    enabled: bool = True,
    extra_args=(),
    python_bin: str | None = None,
    runner=None,
) -> dict:
    """Train & calibrate a switchable Decision Head LoRA via ``train_decision_head.py`` when decision rows exist (Item 6).

    Reusable by both ``exp0_sft.py train`` and canonical refresh pipelines. Auto-discovers sibling
    ``decision-rows.jsonl`` / ``decisions.jsonl`` files beside ``checkpoint_path`` or ``chains_path``
    when ``decision_rows_path`` is omitted, skips cleanly when absent or below ``min_rows``, and
    otherwise invokes ``scripts/neuralese_data/train_decision_head.py``.
    """
    if not enabled:
        return {'status': 'skipped', 'reason': 'disabled'}

    ckpt = Path(checkpoint_path)
    ckpt_dir = ckpt if ckpt.is_dir() else ckpt.parent
    search_dirs: list[Path] = [ckpt_dir]
    if chains_path is not None:
        raw_chains = [chains_path] if isinstance(chains_path, (str, Path)) else list(chains_path)
        for cp in raw_chains:
            if not cp:
                continue
            p = Path(cp)
            cdir = p if p.is_dir() else p.parent
            if cdir not in search_dirs:
                search_dirs.append(cdir)
    rows_path: Path | None = Path(decision_rows_path) if decision_rows_path is not None else None
    if rows_path is None:
        for sdir in search_dirs:
            for fname in _DEFAULT_DECISION_ROW_FILENAMES:
                cand = sdir / fname
                if cand.is_file():
                    rows_path = cand
                    break
            if rows_path is not None:
                break
    if rows_path is None or not rows_path.is_file():
        return {
            'status': 'skipped',
            'reason': 'no_decision_rows',
            'checkpoint': str(ckpt),
            'searched_dir': str(ckpt_dir),
            'searched_dirs': [str(d) for d in search_dirs],
        }

    valid_rows = 0
    with rows_path.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            if isinstance(obj, dict) and isinstance(obj.get('options'), list) and len(obj['options']) >= 2:
                valid_rows += 1

    if valid_rows < int(min_rows):
        return {
            'status': 'skipped',
            'reason': 'insufficient_decision_rows',
            'checkpoint': str(ckpt),
            'decision_rows': str(rows_path),
            'rows': int(valid_rows),
            'min_rows': int(min_rows),
        }

    target_out = Path(out_dir) if out_dir is not None else (ckpt_dir / 'decision-head')
    trainer_script = Path(__file__).resolve().parent / 'train_decision_head.py'
    cmd = [
        str(python_bin or sys.executable),
        str(trainer_script),
        '--checkpoint', str(ckpt),
        '--base', str(base_path),
        '--train-jsonl', str(rows_path),
        '--out-dir', str(target_out),
    ]
    if cal_jsonl is not None:
        cmd.extend(['--cal-jsonl', str(cal_jsonl)])
    for arg in extra_args:
        cmd.append(str(arg))

    if runner is not None:
        runner(cmd)
    else:
        subprocess.run(cmd, check=True)
    return {
        'status': 'trained',
        'checkpoint': str(ckpt),
        'base': str(base_path),
        'decision_rows': str(rows_path),
        'rows': int(valid_rows),
        'out_dir': str(target_out),
        'decision_head_config': str(target_out / 'decision_head.json'),
        'command': cmd,
    }


def stopped_round(stopped_early, round_id):
    """A round stopped via --stop-file keeps its resumable state and exports nothing: no partial round, no factors
    labelled with its round id (with --keep-best-val too: its best step is of an unfinished round), no round marked done.
    The resumed run finishes the round and exports it."""
    return bool(stopped_early and round_id)


def export_round(*, factors, checkpoint, factors_only, round_id, mark_trained):
    """The end of a run after its final learner state: the factor export (``factors``, an async round's, shipped and
    merged on the DGX), the merged checkpoint unless ``factors_only``, and only then the round in the learner's ledger
    (``mark_trained``): a preemption during an export leaves the round unmarked, so the resumed run (cursor at the
    end) exports again instead of skipping a round that has no export."""
    if factors is not None:
        factors()
    if factors is None or not factors_only:
        checkpoint()
    if round_id:
        mark_trained()
        print(json.dumps({'event': 'round trained', 'round_id': round_id}), flush=True)


def bench(args):
    """Eager vs compiled fast forward+backward on the shared LoRA+rows learner core: per-chain loss,
    trainable-leaf gradient agreement and tokens/s."""
    from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner
    episodes = pickle.load(open(args.turns, 'rb'))['episodes']
    chains = [c for c in chains_of(episodes) if args.min_tokens <= len(c['ids']) <= args.max_tokens][:args.chains]
    spec = AdapterSpec.for_sft()

    def run_variant(compile_layers, label):
        device = resolve_device(getattr(args, 'device', 'auto'))
        learner = Lfm3Learner.from_checkpoint(
            args.checkpoint, args.base, spec, device=device,
            fp8_base=False if getattr(args, 'no_fp8_base', False) else None, compile_layers=compile_layers,
            static_buckets=getattr(args, 'static_buckets', None),
        )
        model = learner.model
        params = learner.trainable_parameters()
        grads = [torch.zeros_like(p, dtype=torch.float32) for p in params]
        losses, seconds, tokens = [], 0., 0
        for repeat in range(args.repeats + 1):
            if repeat == 1:
                seconds, tokens = 0., 0
            for chain in chains:
                ids, positions, targets = chain_tensors(chain, device)
                set_checkpointing(model, len(ids), args.activation_gb, parameterization='lora')
                synchronize_device(device)
                started = time.time()
                h = lfm3_fast_train.hidden(model, ids, adapters=learner.bundles,
                                           trainable_rows=learner.trainable_rows, fp8_base=learner.fp8_base)
                nll = token_nll(model, h, positions, targets, trainable_rows=learner.trainable_rows)
                (nll.sum() / len(targets)).backward()
                synchronize_device(device)
                seconds += time.time() - started
                tokens += len(ids)
                if repeat == 0:
                    losses.append(nll.mean().item())
                    for g, p in zip(grads, params):
                        if p.grad is not None:
                            g.add_(p.grad.float())
                for p in params:
                    p.grad = None
        print(json.dumps({'impl': label, 'device': str(device), 'chain_tokens': [len(c['ids']) for c in chains],
                          'loss': [round(x, 5) for x in losses],
                          'fwd_bwd_tokens_per_s': round(tokens / max(seconds, 1e-6)),
                          'cuda_peak_gib': round(peak_memory_allocated_gib(device), 1)}), flush=True)
        return losses, grads

    eager_losses, eager_grads = run_variant(False, 'lora-eager')
    fast_losses, fast_grads = run_variant(True, 'lora-compiled')

    def agreement(x, y):
        dot = sum((a * b).sum().item() for a, b in zip(x, y))
        na = math.sqrt(sum((a * a).sum().item() for a in x))
        nb = math.sqrt(sum((b * b).sum().item() for b in y))
        diff = math.sqrt(sum(((a - b) ** 2).sum().item() for a, b in zip(x, y)))
        return {'cosine': dot / max(na * nb, 1e-12), 'rel_l2': diff / max(na, 1e-12), 'norm_a': na, 'norm_b': nb}

    print(json.dumps({'eager_vs_compiled': agreement(eager_grads, fast_grads)}), flush=True)
    print(json.dumps({'loss_abs_diff_max': max(abs(a - b) for a, b in zip(eager_losses, fast_losses)),
                      'loss_mean_eager': float(np.mean(eager_losses)), 'loss_mean_compiled': float(np.mean(fast_losses))}),
          flush=True)


def build_arg_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    for name in ('parity', 'train', 'bench'):
        p = sub.add_parser(name)
        p.add_argument('--turns', required=name != 'train')
        p.add_argument('--checkpoint', required=True)
        p.add_argument('--base', required=True)
        p.add_argument('--device', default='auto', help='accelerator device: auto (default), tpu, cuda, or cpu')
        p.add_argument('--static-buckets', action=argparse.BooleanOptionalAction, default=None,
                       help='pad packed sequences and head chunks to fixed token buckets (default: on for TPU, off for CUDA/CPU)')
    p = sub.choices['parity']
    p.add_argument('--samples', type=int, default=6)
    p.add_argument('--max-tokens', type=int, default=14000)
    p.add_argument('--bf16-params', action='store_true')
    p = sub.choices['bench']
    p.add_argument('--chains', type=int, default=6)
    p.add_argument('--repeats', type=int, default=2)
    p.add_argument('--min-tokens', type=int, default=9000)
    p.add_argument('--max-tokens', type=int, default=12500)
    p.add_argument('--activation-gb', type=float, default=20.)
    p.add_argument('--fp32-reference', action='store_true')
    p = sub.choices['train']
    p.add_argument('--activation-gb', '--activation-gib', dest='activation_gb', type=float, default=56.,
                   help='saved-activation budget (GiB) per sequence; layers beyond it are recomputed (G4: 80, GB10: 56)')
    p.add_argument('--pack-tokens', type=int, default=-1, help='pack a step\'s chains back to back into rows of at most this many tokens; default: the longest row --activation-gib holds without recompute; 0: one chain per forward')
    p.add_argument('--lora-rank', type=int, default=128, help='LoRA rank on all 9 LFM3 projection families (default 128)')
    p.add_argument('--lora-alpha', type=float, default=None, help='LoRA alpha (default: equal to --lora-rank)')
    p.add_argument('--gate-rank', type=int, default=None, help='optional attention gate_proj rank (<= 16; default frozen)')
    p.add_argument('--no-trainable-rows', action='store_true', help='freeze Neuralese marker/override embedding rows (default trainable)')
    p.add_argument('--marker-init', choices=('text-v1', 'none'), default='text-v1',
                   help="role-marker rows still equal to the base's reserved row start from text (lfm3_learner.MARKER_PHRASES); "
                        "'none' keeps them")
    p.add_argument('--row-lr-scale', type=float, default=10.0,
                   help="the trainable Neuralese role-marker rows' LR as a multiple of --lr (their own optimizer group; 1 = one group's LR)")
    p.add_argument('--token-override-lr-scale', type=float, default=None,
                   help="pretrained token-override rows' (<think>, </think>) LR as a multiple of --lr (default 0.5; "
                        "auto-zeroed to 0.0 when 0 positive override-token targets exist in the training chains; "
                        "pass 10.0 to opt out into legacy coupled scaling)")
    p.add_argument('--no-fp8-base', action='store_true', help='disable Blackwell FP8 frozen-base GEMMs (BF16 base opt-out)')
    p.add_argument('--no-compile', action='store_true', help='disable torch.compile on fast layers')
    p.add_argument('--stock-model', action='store_true', help='use stock HF forward instead of lfm3_fast_train')
    p.add_argument('--tinker-topk-sidecar', default=None,
                   help='Aligned Tinker sparse top-K sidecar (.jsonl or .pkl) written by score_tinker_topk_distill.py')
    p.add_argument('--tinker-topk-kl-weight', type=float, default=None,
                   help='Weight on sparse top-K KL loss at aligned positions (default 0.7 automatically whenever '
                        'chains or sidecar carry teacher_topk targets; 0.0 opts out)')
    p.add_argument('--tinker-topk-ce-weight', type=float, default=None,
                   help='Optional explicit hard-CE weight on aligned passing positions (default: 1.0 - kl_weight; '
                        'always forced to 0.0 on on_policy_only failure chains)')
    p.add_argument('--tinker-topk-temp', type=float, default=TINKER_TOPK_DEFAULT_TEMP,
                   help='Temperature for sparse top-K KL distillation (default 1.0)')
    p.add_argument('--tinker-topk-mode', choices=TINKER_TOPK_VALID_MODES, default=TINKER_TOPK_DEFAULT_MODE,
                   help='Divergence for sparse top-K KL distillation: forward (default), reverse, or jsd')
    p.add_argument('--resume', action='store_true', help='resume from --state-dir (default OUT_DIR/learner-state)')
    p.add_argument('--state-dir', help='resumable learner state directory (default OUT_DIR/learner-state)')
    p.add_argument('--state-save-minutes', type=float, default=15.,
                   help='save resumable learner state atomically every N minutes (default 15 for Colab preemption safety; 0: end only)')
    p.add_argument('--round-id', help='async-train round identifier recorded in learner_state dedup ledger')
    p.add_argument('--export-factors-dir', help='write FP32 LoRA factors + trainable rows + policy_manifest.json (WAN shipping)')
    p.add_argument('--factors-only', action='store_true', help='with --export-factors-dir: skip local 3.4 GB merged checkpoint.pt write (DGX merges)')
    p.add_argument('--max-steps', type=int, default=0, help='stop after this many optimizer steps without writing a checkpoint')
    p.add_argument('--share-prefix-tokens', type=int, default=256,
                   help='compute a prefix that several of a step\'s chains share (system prompt, task prompt, earlier calls) '
                   'once when it is at least this long (exact gradients, lfm3_fast.prefix_tree); 0: every chain whole')
    add_prefix_tree_args(p)
    p.add_argument('--no-neuralese-passthrough', action='store_true',
                   help='imported Neuralese state as fixed context: the same in-graph state from the producer document, '
                   'detached (default: the consumer\'s loss reaches the producer\'s state, NEURALESE_PASSTHROUGH_20261117)')
    p.add_argument('--batch-order', choices=('auto', 'stratified', 'grouped', 'random'), default='auto',
                   help='stratified: every step carries about the whole set\'s source mix (own, teacher, graph, operator '
                   'rows; exp0_sft.stratified_epoch), episodes kept together; grouped: steps from neighbouring episodes '
                   'in token order (shared prefixes in one step), step order shuffled; random: chains shuffled; auto '
                   '(default): stratified')
    p.add_argument('--out-dir', required=True)
    p.add_argument('--epochs', type=int, default=3)
    p.add_argument('--lr', type=float, default=DEFAULT_SFT_LR)
    p.add_argument('--weight-decay', type=float, default=0.)
    p.add_argument('--warmup', type=int, default=8)
    p.add_argument('--min-lr-fraction', type=float, default=0.1)
    p.add_argument('--clip', type=float, default=1.0)
    p.add_argument('--batch-loss-tokens', type=int, default=30000)
    p.add_argument('--seed', type=int, default=20261111)
    p.add_argument('--max-per-task', type=int, default=0)
    p.add_argument('--chains', help='prebuilt sequences pickle ({"chains": [...]}) instead of --turns')
    p.add_argument('--open-goal-mix-check', choices=('on', 'off'), default='on',
                   help='enforce the chain bundle minimum on the post-mask optimizer schedule')
    p.add_argument('--val-chains', action='append', default=[],
                   help='prebuilt validation sequences (repeatable, named by file stem): weighted NLL every --val-every steps')
    p.add_argument('--val-every', type=int, default=50)
    p.add_argument('--checkpoint-at-max-steps', action='store_true',
                   help='with --max-steps: write checkpoint.pt after the last step (short ablations; smokes write none)')
    p.add_argument('--student-top-p', type=float, default=0.95,
                   help='the student\'s own sampled chains (own successes, own Neuralese graph rows; exp0_sft.student_sampled) '
                        'train the NLL under each row\'s top-p nucleus, the law they were sampled with (default 0.95, the '
                        'actor\'s; exp0_sft.targets_nll); 1: the full-softmax NLL for every chain')
    p.add_argument('--second-close', choices=('context', 'train'), default='context',
                   help="with --context-masks on: a reply's second and later </think> and the tokens after each up to the action "
                        'are context (default; exp0_sft.second_close_mask); train: they train like the rest (before 2026-11-19)')
    p.add_argument('--no-decision-objective', action='store_true',
                   help='train decision readout rows (a chain with its option set, sft_sources build) as the plain token '
                   'CE of the chosen reply instead of the option-normalized log score of the readout (default: the '
                   'decision objective, exp0_sft.decision_backward)')
    p.add_argument('--no-decision-reasoning', action='store_true',
                   help='with the decision objective: do not train a reasoned readout\'s sampled reasoning as token CE '
                   '(its options are still scored after it; default: the reasoning span trains, '
                   'exp0_sft.mark_decision_objective)')
    p.add_argument('--decision-margin-weight', type=float, default=0.25,
                   help='hinge logit-margin loss weight on decision chains (default 0.25; 0 opts out)')
    p.add_argument('--decision-margin-target', type=float, default=2.0,
                   help='hinge logit-margin target in nats for decision chains (default 2.0)')
    p.add_argument('--decision-brier-weight', type=float, default=0.10,
                   help='Brier calibration loss weight on decision chains (default 0.10; 0 opts out)')
    p.add_argument('--context-masks', choices=('on', 'off'), default='on',
                   help='on (default): at load, a target row\'s leading empty think block and anything after its end '
                        'token are context in the training and validation chains (exp0_sft.context_masks); off: the '
                        'chains\' own weights')
    p.add_argument('--save-best', action='store_true', help='with --keep-best-val: write checkpoint.pt at every new best validation step')
    p.add_argument('--stop-file', help='stop before the next optimizer step when this file exists (the best-validation checkpoint is written)')
    p.add_argument('--keep-best-val', help='name (file stem) of a --val-chains set: write the checkpoint of the step with its lowest NLL (step 0 counts)')
    p.add_argument('--ambient-p-clean', type=float, default=AMBIENT_P_CLEAN,
                   help='Ambient SFT (arXiv 2611.23229, exp0_sft.ambient_clean): each optimizer step trains the plain SFT '
                        'loss with this probability (default 0.75, the paper\'s), else Temperature Matching to the frozen '
                        'start checkpoint at --ambient-temperature (one extra no-grad forward of the step, 3.4 GB of '
                        'resident teacher weights); 1 opts out (plain SFT)')
    p.add_argument('--ambient-temperature', type=float, default=AMBIENT_TEMPERATURE,
                   help='Temperature Matching temperature T (default 2.5, the paper\'s; large T approaches SFT, 1 is KD)')
    p.add_argument('--ambient-mode', choices=('additive', 'replace'), default=AMBIENT_MODE,
                   help="additive (default): non-clean steps train SFT + (1/p_clean)*TM jointly so 100%% of unique "
                        "1-epoch batches receive full SFT gradient under exact Eq. 4 balance; replace: legacy Algorithm 1 "
                        "coin flip (replaces SFT with TM-only on 1-p_clean of steps)")
    p.add_argument('--hours', type=float, default=0., help='wall-clock budget: at --replan-step the schedule (cosine '
                   'included) is cut to the steps that fit at the measured rate, keeping --reserve-minutes for eval and save')
    p.add_argument('--replan-step', type=int, default=20)
    p.add_argument('--reserve-minutes', type=float, default=25.)
    p.add_argument('--compiler-joint', action=argparse.BooleanOptionalAction, default=True,
                   help='General-training joint compiler hook: jointly train GeneralPromptBottleneck alongside '
                        'the live LFM3 LoRA when training chains contain repeated Natlang call-site headers '
                        '(default: on with header auto-detection and legacy-resume safety; --no-compiler-joint opts out)')
    p.add_argument('--compiler-compressed-tokens', type=int, default=16,
                   help='With --compiler-joint: replace repeated header tokens with K compressed latent tokens (default: 16)')
    p.add_argument('--compiler-subspace-components', type=int, default=0,
                   help='With --compiler-joint: embedding-only default is 0; values >0 require --allow-unused-compiler-subspace '
                        '(use run_t2.py --subspace-components K for live subspace adapter training)')
    p.add_argument('--allow-unused-compiler-subspace', action='store_true', default=False,
                   help='Opt-out: allow --compiler-joint with --compiler-subspace-components > 0 even though coeff_head is unused in forward')
    p.add_argument('--compiler-site-drop', type=float, default=0.25,
                   help='With --compiler-joint: probability of leaving a header unstripped so raw-prompt fluency stays intact (default: 0.25)')
    p.add_argument('--compiler-max-chains-per-step', type=int, default=8,
                   help='With --compiler-joint: cap unbatched compiled forwards per optimizer step, routing surplus chains to the fast packed path (0=unlimited, default: 8)')
    p.add_argument('--compiler-lr', type=float, default=2e-4,
                   help='With --compiler-joint: AdamW learning rate for GeneralPromptBottleneck (default: 2e-4)')
    p.add_argument('--compiler-positional-encoding', action=argparse.BooleanOptionalAction, default=True,
                   help='With --compiler-joint: add sinusoidal positional encoding before header cross-attention (default: on)')
    p.add_argument('--compiler-compress-body-only', action=argparse.BooleanOptionalAction, default=True,
                   help='With --compiler-joint: keep short signature line as visible text and compress instructions body only (default: on)')
    p.add_argument('--allow-fresh-compiler-on-resume', action='store_true', default=False,
                   help='Opt-out: allow --resume --compiler-joint when state-dir has no matching compiler-hook-state.pt')
    p.add_argument('--train-decision-head', action=argparse.BooleanOptionalAction, default=True,
                   help='Automatically train & calibrate the switchable Decision Head LoRA after checkpoint export '
                        'when decision rows exist (default: on; --no-train-decision-head opts out)')
    p.add_argument('--decision-rows', default=None,
                   help='Optional verified decision rows JSONL for post-SFT Decision Head training '
                        '(auto-discovers decision-rows.jsonl beside checkpoint when omitted)')
    return parser


def main(argv=None):
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    parser = build_arg_parser()
    args = parser.parse_args(raw_argv)
    if args.command == 'train':
        args._compiler_joint_explicit = '--compiler-joint' in raw_argv
    LAW_BASE['path'] = getattr(args, 'base', None)
    resolved_dev = resolve_device(getattr(args, 'device', 'auto'))
    if resolved_dev.type == 'cuda':
        from natlang_neuralese.common.cuda_context import ensure_context
        ensure_context()   # GB10: a context can fail to create under host-memory fragmentation; retried
    {'parity': parity, 'train': train, 'bench': bench}[args.command](args)


if __name__ == '__main__':
    main()
