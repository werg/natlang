#!/usr/bin/env python3
"""Train 26B Inkling-2-Mini (on Tinker free GPUs) to encode Knowledge Base / Neuralese slots for LFM3-1.7B.

Uses ``TrainingClient.forward_backward_custom`` + ``tinker_steering.py`` + ``compiled_site.site_loss``:
  1. Inkling (on Tinker's $0.00 GPUs) reads a real source lesson / document / parent context and emits ``[M, K]``
     soft codebook ``logprobs``.
  2. Local ``SteeringCodebook`` maps those logprobs to continuous unit-RMS ``z_kb [M, d_lfm]`` slots.
  3. Local ``LFM3-1.7B`` + ``CompiledSiteHead`` consumes ``z_kb`` via ``site_loss`` on the downstream coding/agentic
     target call (action-only tokens) and measures detached shuffled-``z`` ablation gain.
  4. Exact gradients update local ``SteeringCodebook`` (and optional ``CompiledSiteHead``/basis) AND flow back via
     ``weights = -dLoss/dLogprobs`` into 26B ``Inkling-2-Mini``'s LoRA weights on Tinker's GPUs.
  5. Winning ``z_kb`` vectors (``ablation_gain >= --min-bank-gain``) are banked to JSONL for offline KB population
     and ``LFM3`` producer distillation.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.compiler.compiled_site import (  # noqa: E402
    CompiledSiteConfig,
    CompiledSiteHead,
    LearnedBankBasis,
    create_learned_compiler_basis,
    site_loss,
)
from natlang_neuralese.compiler.tinker_steering import (  # noqa: E402
    SteeringCodebook,
    SteeringConfig,
    bank_steering_vectors,
    build_steering_datum,
    make_tinker_steering_loss_fn,
    select_codebook_token_ids,
)
from score_decision_teacher import (  # noqa: E402
    TINKER_FREE_MODEL,
    _render_tinker_prompt_ids,
    load_tinker_api_key,
    load_tinker_renderer_and_tokenizer,
)
from tinker_natlang import (  # noqa: E402
    TINKER_OAI_BASE_URL,
    _git_commit,
    _publish_recovery_pointer,
    await_tinker_future,
    iter_jsonl_rows,
    iter_shuffled_rows,
    load_held_exclusions,
    row_is_held,
)


KB_ENCODER_SYSTEM_PROMPT = (
    'You are the Natlang Neuralese Knowledge-Base Encoder. '
    'Read the provided lesson, repository context, or parent reasoning trace and emit compact '
    'latent steering codes that best help a smaller local executor solve the downstream task.'
)


_PRIVILEGED_TEXT_FIELDS = (
    'kb_experience_text',
    'privileged_context',
    'source_text',
    'lesson',
    'document',
    'sibling_lesson',
)


def extract_privileged_source_text(row: Mapping[str, Any], *, require_privileged: bool = True) -> str:
    """Extract genuine privileged KB context from ``row`` without self-leaking ``experience_text`` or ``header``.

    When ``require_privileged=True`` (default), rejects rows that lack a genuine privileged field or whose source
    text merely duplicates ``row['header']``. Opt-out (``require_privileged=False``) restores the legacy fallback
    for isolated smoke tests.
    """
    header = str(row.get('header') or '').strip()
    source_text = ''
    for field in _PRIVILEGED_TEXT_FIELDS:
        val = str(row.get(field) or '').strip()
        if val:
            source_text = val
            break
    if not source_text:
        if require_privileged:
            raise ValueError(
                f"Row {row.get('task_id')!r} missing genuine privileged context "
                f"({', '.join(_PRIVILEGED_TEXT_FIELDS)}); refusing self-leaking experience_text/header fallback "
                '(pass --no-require-privileged only for legacy smoke tests)'
            )
        source_text = str(row.get('experience_text') or header or '').strip()
    if not source_text:
        raise ValueError(f"Row {row.get('task_id')!r} has empty KB source text")
    if require_privileged and header and source_text == header:
        raise ValueError(
            f"Row {row.get('task_id')!r} privileged source_text duplicates row['header'] (non-privileged leak)"
        )
    return source_text


def format_kb_encoding_messages(
    row: Mapping[str, Any],
    *,
    system_prompt: str = KB_ENCODER_SYSTEM_PROMPT,
    require_privileged: bool = True,
) -> list[dict[str, str]]:
    """Build the Inkling prompt messages from a KB-encoding training row."""
    scope = str(row.get('scope') or 'agentic')
    source_text = extract_privileged_source_text(row, require_privileged=require_privileged)
    task_hint = str(row.get('task_hint') or row.get('family') or '').strip()
    user_parts = [f'Scope: {scope}']
    if task_hint:
        user_parts.append(f'Task family: {task_hint}')
    user_parts.append('Knowledge / parent context to encode into Neuralese KB slots:')
    user_parts.append(source_text)
    return [
        {'role': 'system', 'content': system_prompt},
        {'role': 'user', 'content': '\n\n'.join(user_parts)},
    ]


def extract_consumer_query_text(row: Mapping[str, Any]) -> str:
    """Extract the consumer call's query text for live KB ``query_Q`` / writer target-key alignment."""
    from natlang_neuralese.compiler.call_query import experience_query_text
    from natlang_neuralese.compiler.hkb_bridge import strip_seed_kb_query_boilerplate

    query = experience_query_text(row)
    if query:
        return query
    msgs = row.get('messages')
    if isinstance(msgs, Sequence):
        for m in msgs:
            if isinstance(m, Mapping) and m.get('role') == 'user':
                content = m.get('content')
                if isinstance(content, str) and content.strip():
                    cleaned = strip_seed_kb_query_boilerplate(content).strip()
                    return cleaned or content.strip()
    return str(row.get('task_hint') or row.get('family') or row.get('task_id') or 'default').strip()


def compute_batch_target_keys(
    rows: Sequence[Mapping[str, Any]],
    *,
    writer: Any,
    engine: Any = None,
    device: str | torch.device = 'cpu',
) -> torch.Tensor:
    """Encode each row's consumer query text with the live KB writer (``query_Q``) -> normalized ``[B, key_dim]``."""
    if not rows:
        raise ValueError('compute_batch_target_keys requires a non-empty batch')
    query_texts = [extract_consumer_query_text(r) for r in rows]
    with torch.no_grad():
        raw_keys = writer.encode_query_texts(engine, query_texts)
        if not torch.is_tensor(raw_keys):
            raw_keys = torch.as_tensor(raw_keys, dtype=torch.float32)
        keys = torch.nn.functional.normalize(raw_keys.detach().to(device=device, dtype=torch.float32), dim=-1)
    if keys.ndim != 2 or int(keys.shape[0]) != len(rows):
        raise ValueError(f'writer.encode_query_texts returned shape {tuple(keys.shape)}, expected ({len(rows)}, key_dim)')
    return keys


def write_bank_entries_to_scoped_kb(
    records: Sequence[Mapping[str, Any]],
    kb: Any,
    *,
    default_scope: str = 'natlang:global',
    default_log_sigma: float = -1.4,
    min_ablation_gain: float = 0.0,
    allow_untrained_keys: bool = False,
) -> int:
    """Write banked Inkling KB records (carrying ``z_slots [M, d]`` + 128-d trained ``key``) into ``ScopedExperienceKB``.

    Preserves the full multi-slot representation by importing every slot ``m in 0..M-1`` as its own ``ExperienceEntry``
    (distinct ``record_id`` suffixed ``_s{m}``, exact RMS-normalized ``z_slots[m]``, shared aligned retrieval key, and
    ``slot_index=m`` metadata). Refuses records whose retrieval key was not trained (``key_trained is False`` or absent)
    unless ``allow_untrained_keys=True`` is explicitly passed for legacy files.
    """
    import hashlib
    from natlang_neuralese.compiler.hkb_bridge import ExperienceEntry

    entries: list[ExperienceEntry] = []
    for idx, rec in enumerate(records):
        if float(rec.get('ablation_gain', 0.0)) < float(min_ablation_gain):
            continue
        if rec.get('key') is None or rec.get('z_slots') is None:
            continue
        if not allow_untrained_keys and not bool(rec.get('key_trained', False)):
            raise ValueError(
                f"Refusing steering bank record idx={idx} task_id={rec.get('task_id')!r} with untrained retrieval key "
                "(key_trained is not True); train with target_keys / --writer-warmstart or pass "
                "allow_untrained_keys=True explicitly for legacy bank files"
            )
        key_t = torch.nn.functional.normalize(torch.as_tensor(rec['key'], dtype=torch.float32).reshape(-1), dim=-1)
        z_t = torch.as_tensor(rec['z_slots'], dtype=torch.float32)
        if z_t.ndim == 2:
            slots = [z_t[m] for m in range(int(z_t.shape[0]))]
        else:
            slots = [z_t.reshape(-1)]
        scope = str(rec.get('scope') or default_scope)
        if not (scope == 'natlang:global' or scope.startswith(('group:', 'repo:', 'fn:'))):
            scope = f'group:{scope}'
        tid = str(rec.get('task_id') or '').strip()
        if not tid:
            continue
        text = str(rec.get('text') or rec.get('source_text') or '')[:1600]
        base_rid = 'ink_' + hashlib.sha256(f'{scope}\x00{tid}\x00{idx}\x00{text[:128]}'.encode()).hexdigest()[:20]
        for m, raw_slot in enumerate(slots):
            val_t = raw_slot / raw_slot.pow(2).mean().sqrt().clamp_min(1e-6)
            entries.append(ExperienceEntry(
                record_id=f'{base_rid}_s{m}',
                scope=scope,
                key=key_t,
                value=val_t,
                text=text,
                task_ids=(tid,),
                strength=1.0,
                kind='guidance',
                log_sigma=torch.full_like(val_t, float(default_log_sigma)),
                slot_index=m,
            ))
    return kb.add_many(entries) if entries else 0


def make_site_loss_student_fn(
    batch_sites: Sequence[Mapping[str, Any]],
    *,
    engine: Any,
    head: CompiledSiteHead,
    adapter_id: str,
    basis_module: LearnedBankBasis | None = None,
    site_loss_fn: Callable[..., float] = site_loss,
) -> Callable[[int, torch.Tensor], torch.Tensor]:
    """Wrap ``compiled_site.site_loss`` in an exact single-pass gradient bridge for ``tinker_steering``.

    When ``z_slots.requires_grad`` is True (training pass), calls ``site_loss(..., z_kb=z_leaf, backward=True)`` to
    compute exact ``grad_z = d(site_loss)/d(z_kb)`` and immediately frees LFM3's activation graph, returning a
    surrogate scalar with exact forward value ``loss_val`` and exact gradient ``grad_z`` w.r.t. ``z_slots``.
    When ``z_slots.requires_grad`` is False (detached shuffled-``z`` ablation check), runs fast forward-only
    ``site_loss(..., backward=False)``.
    """
    n_batch = max(1, len(batch_sites))

    def _student_loss(batch_idx: int, z_slots: torch.Tensor) -> torch.Tensor:
        item = batch_sites[batch_idx]
        m = int(z_slots.shape[0])
        kb_valid = torch.ones((1, m), dtype=torch.bool, device=z_slots.device)
        w_kb = torch.full((1, m), 1.0 / float(m), dtype=torch.float32, device=z_slots.device)

        if not z_slots.requires_grad or not torch.is_grad_enabled():
            loss_val = float(
                site_loss_fn(
                    engine,
                    head,
                    item['site'],
                    adapter_id=adapter_id,
                    init_block=item['init_block'],
                    z_kb=z_slots.detach().unsqueeze(0),
                    kb_valid=kb_valid,
                    w_kb=w_kb,
                    basis_module=basis_module,
                    apply_dropout=False,
                    backward=False,
                )
            )
            return torch.tensor(loss_val, dtype=torch.float32, device=z_slots.device)

        z_leaf = z_slots.detach().clone().unsqueeze(0).requires_grad_(True)
        loss_val = float(
            site_loss_fn(
                engine,
                head,
                item['site'],
                adapter_id=adapter_id,
                init_block=item['init_block'],
                z_kb=z_leaf,
                kb_valid=kb_valid,
                w_kb=w_kb,
                basis_module=basis_module,
                apply_dropout=True,
                backward=True,
                scale=1.0 / float(n_batch),
            )
        )
        grad_z = z_leaf.grad[0].detach() if z_leaf.grad is not None else torch.zeros_like(z_slots)
        # Note: make_tinker_steering_loss_fn averages student_losses over n_batch, so scale grad_z by n_batch
        # to cancel the 1/n_batch in site_loss and yield exact d(mean_student_loss)/d(z_slots).
        grad_for_mean = grad_z * float(n_batch)
        dot = (z_slots * grad_for_mean).sum()
        return dot + (loss_val - float(dot.detach().item()))

    return _student_loss


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description='Train Inkling-2-Mini (Tinker GPUs) as a differentiable Neuralese KB encoder for LFM3-1.7B.'
    )
    p.add_argument('--data', nargs='+', required=True, help='Input .jsonl or .jsonl.zst KB-encoding rows')
    p.add_argument('--work', required=True, help='Output directory for logs, codebook, and banked z vectors')
    p.add_argument('--t2-state', required=True, help='Path to LFM3 CompiledSiteHead checkpoint (best-compiler-state.pt)')
    p.add_argument('--lfm-checkpoint', required=True, help='Path to LFM3-1.7B policy checkpoint.pt')
    p.add_argument('--lfm-base', required=True, help='Path to LFM3-1.7B HF base snapshot directory')
    p.add_argument('--base-model', default=TINKER_FREE_MODEL)
    p.add_argument('--resume-state', default=None, help='Optional Tinker state path (e.g. from tinker-inkling-sft-v2)')
    p.add_argument('--key-file', default=None, help='Path to Tinker API key file (default: env or ~/tinker)')
    p.add_argument('--lora-rank', type=int, default=32)
    p.add_argument('--num-slots', type=int, default=4, help='Number of Neuralese KB slots per encoded document')
    p.add_argument('--codebook-size', type=int, default=16, help='Number of discrete codebook tokens queried per slot (<=20 for Tinker dense 2D target_tokens)')
    p.add_argument('--temperature', type=float, default=1.0)
    p.add_argument('--kl-uniform-weight', type=float, default=2e-4)
    p.add_argument('--kl-mode', default='batch_marginal', choices=('batch_marginal', 'per_slot'),
                   help='Codebook KL regularizer mode: batch_marginal (default, load-balancing) or per_slot (legacy)')
    p.add_argument('--noise-std', type=float, default=0.01)
    p.add_argument('--inkling-lr', type=float, default=3e-5)
    p.add_argument('--local-lr', type=float, default=1e-3, help='Learning rate for local SteeringCodebook (+ optional head)')
    p.add_argument('--train-head', action=argparse.BooleanOptionalAction, default=True,
                   help='Also update local CompiledSiteHead alongside SteeringCodebook and Inkling (default: on; --no-train-head / --freeze-head opts out)')
    p.add_argument('--freeze-head', dest='train_head', action='store_false',
                   help='Alias for --no-train-head: keep local CompiledSiteHead frozen while training SteeringCodebook and Inkling')
    p.add_argument('--batch-size', type=int, default=4)
    p.add_argument('--max-steps', type=int, default=100)
    p.add_argument('--save-every', type=int, default=25)
    p.add_argument('--keep-checkpoints', type=int, default=1)
    p.add_argument('--min-bank-gain', type=float, default=0.02,
                   help='Minimum shuffled-z ablation gain required to bank z into offline KB JSONL')
    p.add_argument('--device', default='cuda')
    p.add_argument('--dtype', default='bfloat16', choices=('bfloat16', 'float16', 'float32'))
    p.add_argument('--seed', type=int, default=42)
    p.add_argument('--shuffle-buffer', type=int, default=256)
    p.add_argument('--held-manifest', action='append', default=None,
                   help='Optional held-eval manifest.json (repeatable)')
    p.add_argument('--allow-unverified-held', action='store_true', default=False)
    p.add_argument('--require-privileged', action=argparse.BooleanOptionalAction, default=True,
                   help='Require genuine privileged context (kb_experience_text/source_text/lesson/document) instead of self-leaking experience_text/header (default: on)')
    p.add_argument('--key-dim', type=int, default=128,
                   help='Retrieval key dimension emitted alongside z_slots for direct ScopedExperienceKB ingestion (default: 128)')
    p.add_argument('--writer-warmstart', default=None,
                   help='Directory with writer_H.pt + query_Q.pt for PplxWarmstartWriter target_keys alignment')
    p.add_argument('--pplx-revision', default=None,
                   help='Pinned HF revision SHA for pplx-embed-v2-late-0.6b (required with --writer-warmstart)')
    p.add_argument('--writer-backend', default='auto', choices=('auto', 'pplx', 'embed', 'none'),
                   help='KB query encoder for target_keys (default: pplx when --writer-warmstart is set, else none; embed for CPU tests)')
    p.add_argument('--key-loss-weight', type=float, default=0.1,
                   help='Weight on cosine + InfoNCE retrieval key alignment loss (default: 0.1; 0.0 opts out)')
    p.add_argument('--key-nce-temperature', type=float, default=0.1,
                   help='Temperature for in-batch InfoNCE retrieval key loss (default: 0.1)')
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    import tinker
    from natlang_neuralese.compiler import run_t2
    from natlang_neuralese.serve import load_native_engine
    from natlang_neuralese.serve.store import TensorStore

    args = parse_args(argv)
    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    raw_manifests = args.held_manifest
    if isinstance(raw_manifests, (list, tuple)):
        excl_union: set[str] = set()
        for m in (raw_manifests or [None]):
            excl_union.update(load_held_exclusions(m, allow_unverified=bool(args.allow_unverified_held)))
        excluded = frozenset(excl_union)
    else:
        excluded = load_held_exclusions(raw_manifests, allow_unverified=bool(args.allow_unverified_held))

    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    log_path = work / 'train.jsonl'
    bank_path = work / 'kb-steering-bank.jsonl'
    latest_path = work / 'latest.json'

    # 1. Load local frozen LFM3-1.7B + CompiledSiteHead consumer.
    saved = torch.load(args.t2_state, map_location='cpu', weights_only=False)
    cfg_dict = saved['config']
    site_cfg = CompiledSiteConfig.from_dict(cfg_dict) if isinstance(cfg_dict, dict) else cfg_dict
    engine = load_native_engine(
        str(args.lfm_checkpoint),
        base=str(args.lfm_base),
        device=args.device,
        dtype=getattr(torch, args.dtype),
        training_state=False,
    )
    engine.store = TensorStore(work / 'store')
    head = CompiledSiteHead(site_cfg).to(args.device)
    head.load_state_dict(saved['head'], strict=False)
    if not args.train_head:
        for p in head.parameters():
            p.requires_grad_(False)
        head.eval()

    basis_module = None
    if saved.get('basis') is not None:
        basis_module = create_learned_compiler_basis(engine, site_cfg.targets, site_cfg.rank)
        basis_module.load_state_dict(saved['basis'])
        basis_id, adapter_id = basis_module.save_artifact(engine)
        basis_module.basis_id = basis_id
        basis_module.adapter_id = adapter_id
        basis_module = basis_module.to(args.device)
        if not args.train_head:
            for p in basis_module.parameters():
                p.requires_grad_(False)
    else:
        adapter_id = str(saved['adapter_id'])

    steer_cfg = SteeringConfig(
        num_slots=int(args.num_slots),
        codebook_size=int(args.codebook_size),
        d_lfm=int(site_cfg.value_dim),
        key_dim=int(args.key_dim),
        temperature=float(args.temperature),
        kl_uniform_weight=float(args.kl_uniform_weight),
        kl_mode=str(getattr(args, 'kl_mode', 'batch_marginal')),
        noise_std=float(args.noise_std),
    )
    codebook = SteeringCodebook(steer_cfg).to(args.device)
    param_groups: list[dict[str, Any]] = [{'params': list(codebook.parameters()), 'lr': float(args.local_lr)}]
    local_params = list(codebook.parameters())
    if args.train_head:
        head_params = [p for p in head.parameters() if p.requires_grad]
        if basis_module is not None:
            head_params.extend(p for p in basis_module.parameters() if p.requires_grad)
        if head_params:
            param_groups.append({'params': head_params, 'lr': min(float(args.local_lr), 2e-4)})
            local_params.extend(head_params)
    local_opt = torch.optim.AdamW(param_groups, weight_decay=0.01)

    # Optional frozen KB query encoder (PplxWarmstartWriter in production, LiveExperienceWriter on CPU tests)
    # so SteeringCodebook.key_weight and Inkling's codebook distribution align with the live KB query space.
    kb_writer: Any = None
    backend = str(args.writer_backend)
    if backend == 'auto':
        backend = 'pplx' if args.writer_warmstart else 'none'
    if backend != 'none' and float(args.key_loss_weight) > 0.0 and int(steer_cfg.key_dim) > 0:
        from natlang_neuralese.compiler.live_kb_writer import (
            LiveExperienceWriter,
            PplxWarmstartWriter,
            _engine_embedding_weight,
        )
        if backend == 'pplx':
            if not args.writer_warmstart:
                raise ValueError('--writer-backend pplx requires --writer-warmstart (writer_H.pt, query_Q.pt)')
            if not args.pplx_revision:
                raise ValueError('--writer-backend pplx requires --pplx-revision (pinned HF commit SHA)')
            kb_writer = PplxWarmstartWriter.from_warmstart(
                revision=str(args.pplx_revision),
                warmstart_dir=str(args.writer_warmstart),
                value_dim=int(site_cfg.value_dim),
                key_dim=int(steer_cfg.key_dim),
                device=args.device,
                dtype=getattr(torch, args.dtype),
            ).eval()
        elif backend == 'embed':
            embed_dim = int(_engine_embedding_weight(engine).shape[-1])
            kb_writer = LiveExperienceWriter(
                embed_dim, value_dim=int(site_cfg.value_dim), key_dim=int(steer_cfg.key_dim),
            ).to(args.device).eval()
        if kb_writer is not None:
            for p in kb_writer.parameters():
                p.requires_grad_(False)

    # 2. Connect to Tinker 26B Inkling-2-Mini training client.
    sc = tinker.ServiceClient()
    rc = tinker.RestClient()
    if args.resume_state:
        tc = await_tinker_future(sc.create_training_client_from_state_with_optimizer(args.resume_state), op_name='create_training_client_from_state')
    else:
        tc = await_tinker_future(sc.create_lora_training_client(
            base_model=args.base_model,
            rank=int(args.lora_rank),
            seed=int(args.seed),
            train_attn=True,
            train_mlp=True,
            train_unembed=True,
            user_metadata={'project': 'natlang', 'mode': 'inkling_kb_encoder', 'commit': _git_commit()},
        ), op_name='create_lora_training_client')

    renderer, tokenizer = load_tinker_renderer_and_tokenizer(tc, args.base_model)
    _cb_codes, cb_token_ids = select_codebook_token_ids(tokenizer, steer_cfg.codebook_size)

    sites_cache = run_t2.Sites(engine, work, mask_context=True)
    raw_stream = (r for r in iter_jsonl_rows(args.data) if str(r.get('split') or 'train') == 'train')
    row_stream = iter_shuffled_rows(raw_stream, buffer_size=int(args.shuffle_buffer), seed=int(args.seed))

    saved_samplers: list[str] = []
    saved_states: list[str] = []
    step = 0
    total_banked = 0
    batch_rows: list[dict[str, Any]] = []
    t0 = time.monotonic()

    def _run_batch(rows_chunk: list[dict[str, Any]]) -> None:
        nonlocal step, total_banked
        step += 1
        st0 = time.monotonic()
        datums = []
        batch_sites = []
        for r in rows_chunk:
            msgs = format_kb_encoding_messages(r, require_privileged=bool(args.require_privileged))
            prompt_ids = _render_tinker_prompt_ids(msgs, tokenizer, renderer=renderer)
            d, _pos = build_steering_datum(prompt_ids, cb_token_ids, num_slots=steer_cfg.num_slots, tinker_mod=tinker)
            datums.append(d)
            batch_sites.append({'site': sites_cache.row(r), 'init_block': sites_cache.block(r)})

        bank_records: list[dict[str, Any]] = []

        def _capture(recs: list[dict[str, Any]]) -> None:
            for rec in recs:
                src_row = rows_chunk[rec['batch_idx']]
                rec['task_id'] = src_row.get('task_id') or src_row.get('id')
                rec['scope'] = src_row.get('scope', 'agentic')
                try:
                    rec['text'] = extract_privileged_source_text(
                        src_row, require_privileged=bool(args.require_privileged),
                    )[:1600]
                except ValueError:
                    pass
                bank_records.append(rec)

        local_opt.zero_grad(set_to_none=True)
        target_keys = (
            compute_batch_target_keys(rows_chunk, writer=kb_writer, engine=engine, device=args.device)
            if kb_writer is not None else None
        )
        student_fn = make_site_loss_student_fn(
            batch_sites, engine=engine, head=head, adapter_id=adapter_id, basis_module=basis_module,
        )
        custom_loss = make_tinker_steering_loss_fn(
            codebook,
            student_fn,
            device=args.device,
            on_bank_batch=_capture,
            target_keys=target_keys,
            key_loss_weight=float(args.key_loss_weight),
            key_nce_temperature=float(args.key_nce_temperature),
        )
        fb_fut = tc.forward_backward_custom(datums, custom_loss)
        opt_fut = tc.optim_step(tinker.AdamParams(learning_rate=float(args.inkling_lr), grad_clip_norm=1.0))
        fb = await_tinker_future(fb_fut, op_name='forward_backward_custom')
        await_tinker_future(opt_fut, op_name='optim_step')
        torch.nn.utils.clip_grad_norm_(local_params, 1.0)
        local_opt.step()

        banked_now = bank_steering_vectors(bank_records, bank_path, min_ablation_gain=float(args.min_bank_gain))
        total_banked += banked_now

        rec_log: dict[str, Any] = {
            'event': 'inkling_kb_encoder_step',
            'step': step,
            'batch_size': len(rows_chunk),
            'banked_now': banked_now,
            'total_banked': total_banked,
            'step_s': round(time.monotonic() - st0, 2),
            'metrics': dict(getattr(fb, 'metrics', None) or {}),
        }
        if args.save_every > 0 and step % int(args.save_every) == 0:
            sp = await_tinker_future(tc.save_weights_for_sampler(f'kbenc-step-{step:06d}'), op_name='save_weights_for_sampler').path
            stp = await_tinker_future(tc.save_state(f'kbenc-state-{step:06d}'), op_name='save_state').path
            saved_samplers.append(sp)
            saved_states.append(stp)
            save_payload: dict[str, Any] = {
                'step': step,
                'steering_config': steer_cfg.__dict__,
                'codebook': codebook.state_dict(),
                'codebook_token_ids': cb_token_ids,
                'sampler_path': sp,
                'state_path': stp,
            }
            if args.train_head:
                save_payload['head'] = head.state_dict()
                save_payload['config'] = site_cfg.to_dict()
                if basis_module is not None:
                    save_payload['basis'] = basis_module.state_dict()
            codebook_path = work / f'codebook-step-{step:06d}.pt'
            tmp = codebook_path.with_suffix('.pt.tmp')
            with tmp.open('wb') as handle:
                torch.save(save_payload, handle)
                handle.flush()
                os.fsync(handle.fileno())
            tmp.replace(codebook_path)
            _publish_recovery_pointer(latest_path, {
                'mode': 'inkling_kb_encoder',
                'step': step,
                'sampler_path': sp,
                'state_path': stp,
                'codebook_path': str(codebook_path),
                'oai_base_url': TINKER_OAI_BASE_URL,
                'commit': _git_commit(),
            }, rc, saved_samplers, saved_states, args.keep_checkpoints)
            rec_log['sampler_path'] = sp
            rec_log['state_path'] = stp

        with log_path.open('a', encoding='utf-8') as fh:
            fh.write(json.dumps(rec_log, sort_keys=True) + '\n')
        print(json.dumps(rec_log, sort_keys=True), flush=True)

    for row in row_stream:
        if args.max_steps > 0 and step >= int(args.max_steps):
            break
        if row_is_held(row, excluded):
            continue
        batch_rows.append(row)
        if len(batch_rows) >= int(args.batch_size):
            _run_batch(batch_rows)
            batch_rows = []

    if batch_rows and (args.max_steps <= 0 or step < int(args.max_steps)):
        _run_batch(batch_rows)

    summary = {
        'event': 'inkling_kb_encoder_done',
        'steps': step,
        'total_banked': total_banked,
        'elapsed_s': round(time.monotonic() - t0, 2),
    }
    print(json.dumps(summary, sort_keys=True), flush=True)
    return summary


if __name__ == '__main__':
    main()
