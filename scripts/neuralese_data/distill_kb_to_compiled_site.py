#!/usr/bin/env python3
"""Opt-in CLI: distill a verified narrow per-program KB-only SFT teacher into Mode-P ``CompiledSiteHead``.

Reads a ``natlang.kb-distill-teacher/1`` JSONL manifest + ``.pt`` tensor sidecar, freezes the native backbone,
optimizes ONLY ``CompiledSiteHead`` (and optional ``LearnedBankBasis``) in FP32 master weights via temperature-scaled
forward KL + optional task CE, gates on the confirmation split (``student_ce < base_ce`` and bit-exact
``cross_program_drift == 0.0``), and optionally exports a 4-engine-portable Mode-P release (``compile_release``:
``soft:instructions`` native state + ``xs`` adapter).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import torch

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training' / 'neuralese'), str(REPO)]

from natlang_neuralese.compiler.compiled_site import (  # noqa: E402
    CompiledSiteConfig,
    CompiledSiteHead,
    compile_release,
    create_compiler_adapter,
    create_learned_compiler_basis,
    state_layout,
)
from natlang_neuralese.compiler.kb_distill import (  # noqa: E402
    DEFAULT_CE_WEIGHT,
    DEFAULT_KL_TEMPERATURE,
    DEFAULT_KL_WEIGHT,
    KBDistillConfig,
    KBDistillItem,
    distill_compiled_site_from_kb_teacher,
    load_kb_teacher_cache,
)
from natlang_neuralese.compiler.run_t2 import Sites, _jsonl  # noqa: E402
from natlang_neuralese.model.native_adapters import target_parameters  # noqa: E402
from natlang_neuralese.serve import load_native_engine  # noqa: E402
from natlang_neuralese.serve.store import TensorStore  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--teacher-manifest', type=Path, required=True,
                   help='natlang.kb-distill-teacher/1 JSONL manifest (+ .pt sidecar)')
    p.add_argument('--confirm-manifest', type=Path, default=None,
                   help='Optional separate confirmation-split manifest (defaults to split=="confirm" rows in --teacher-manifest)')
    p.add_argument('--rows', type=Path, default=None,
                   help='Optional run_t2 prepared rows JSONL(.zst) used to resolve site_key/header when manifest rows omit inline site')
    p.add_argument('--cross-program-rows', type=Path, default=None,
                   help='Optional unrelated-program run_t2 rows JSONL(.zst) for explicit cross-program drift verification')
    p.add_argument('--checkpoint', type=Path, required=True, help='Frozen LFM3 native checkpoint directory')
    p.add_argument('--base', type=Path, default=None, help='Optional HF base directory for native checkpoint')
    p.add_argument('--t2-state', type=Path, default=None,
                   help='Optional existing T2 learner-state.pt to warm-start CompiledSiteHead (+ LearnedBankBasis)')
    p.add_argument('--out', type=Path, required=True, help='Output directory for distilled-state.pt, report.json, and release/')
    p.add_argument('--store-dir', type=Path, default=None, help='Optional TensorStore cache directory')
    p.add_argument('--program-id', default=None, help='Optional program_id filter on the teacher manifest')
    p.add_argument('--steps', type=int, default=100)
    p.add_argument('--batch-size', type=int, default=1)
    p.add_argument('--lr', type=float, default=5e-4)
    p.add_argument('--basis-lr', type=float, default=1e-4)
    p.add_argument('--weight-decay', type=float, default=0.01)
    p.add_argument('--clip', type=float, default=1.0)
    p.add_argument('--rank', type=int, default=16)
    p.add_argument('--inner-rank', type=int, default=4)
    p.add_argument('--temperature', type=float, default=DEFAULT_KL_TEMPERATURE)
    p.add_argument('--kl-weight', type=float, default=DEFAULT_KL_WEIGHT)
    p.add_argument('--ce-weight', type=float, default=DEFAULT_CE_WEIGHT)
    p.add_argument('--adapter-distill-weight', type=float, default=0.0)
    p.add_argument('--use-topk-tail', action='store_true', default=False,
                   help='Include teacher tail bucket in sparse KL (requires --temperature 1.0)')
    p.add_argument('--learn-basis', action=argparse.BooleanOptionalAction, default=True)
    p.add_argument('--kv', action=argparse.BooleanOptionalAction, default=True)
    p.add_argument('--adapter', action=argparse.BooleanOptionalAction, default=True)
    p.add_argument('--allow-unverified-teacher', action='store_true', default=False,
                   help='Opt-out: allow teachers with kb_swapped_minus_real_nats <= 0')
    p.add_argument('--export-release', action=argparse.BooleanOptionalAction, default=True,
                   help='Export Mode-P compiled-site release/ (soft:instructions + xs adapter) when gate passes')
    p.add_argument('--export-unverified-release', action='store_true', default=False,
                   help='Opt-out: export release/ even if confirmation gate is absent or fails')
    p.add_argument('--device', default='cpu')
    p.add_argument('--dtype', default='float32')
    p.add_argument('--seed', type=int, default=0)
    return p


def _index_rows(rows_path: Path | None) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    by_key: dict[str, dict[str, Any]] = {}
    by_header: dict[str, dict[str, Any]] = {}
    if rows_path is None:
        return by_key, by_header
    for row in _jsonl(rows_path):
        if row.get('key'):
            by_key[str(row['key'])] = row
        if row.get('header') and str(row['header']) not in by_header:
            by_header[str(row['header'])] = row
    return by_key, by_header


def _sample_to_item(engine, sites: Sites, sample, by_key: dict[str, dict], by_header: dict[str, dict]) -> KBDistillItem:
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
    if sample.site_key and sample.site_key in by_key:
        matched = by_key[sample.site_key]
    elif sample.header and sample.header in by_header:
        matched = by_header[sample.header]
    if matched is None:
        raise ValueError(
            f'sample {sample.sample_id!r} has no inline site and matched no row in --rows '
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


def run_cli(args: argparse.Namespace, *, engine=None) -> dict[str, Any]:
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    if engine is None:
        engine = load_native_engine(
            str(args.checkpoint),
            base=(None if args.base is None else str(args.base)),
            device=args.device,
            dtype=getattr(torch, args.dtype),
            training_state=False,
        )
        store_dir = args.store_dir or (out / 'store')
        engine.store = TensorStore(store_dir)

    all_samples = load_kb_teacher_cache(
        args.teacher_manifest,
        expected_decoder_identity=engine.native_identity,
        allow_unverified_teacher=bool(args.allow_unverified_teacher),
        program_id=args.program_id,
    )
    train_samples = [s for s in all_samples if s.split == 'train']
    if args.confirm_manifest is not None:
        confirm_samples = load_kb_teacher_cache(
            args.confirm_manifest,
            expected_decoder_identity=engine.native_identity,
            allow_unverified_teacher=bool(args.allow_unverified_teacher),
            program_id=args.program_id,
        )
    else:
        confirm_samples = [s for s in all_samples if s.split in ('confirm', 'dev', 'eval')]

    if not train_samples:
        raise ValueError(f'{args.teacher_manifest}: no train samples matched filter program_id={args.program_id!r}')

    by_key, by_header = _index_rows(args.rows)
    sites = Sites(engine, out)
    sites.path.parent.mkdir(parents=True, exist_ok=True)
    train_items = [_sample_to_item(engine, sites, s, by_key, by_header) for s in train_samples]
    confirm_items = (
        [_sample_to_item(engine, sites, s, by_key, by_header) for s in confirm_samples]
        if confirm_samples else None
    )

    cross_items = None
    if args.cross_program_rows is not None:
        cross_rows = list(_jsonl(args.cross_program_rows))
        cross_items = [
            KBDistillItem(
                site=sites.row(r),
                init_block=sites.block(r),
                program_id=str(r.get('family') or r.get('site') or 'cross'),
                scope=str(r.get('site') or 'cross'),
            )
            for r in cross_rows
        ]

    # Build or warm-start CompiledSiteHead + optional LearnedBankBasis.
    sample_block = train_items[0].init_block
    targets = tuple(sorted(target_parameters(engine.shared_model)))
    basis_module = None
    if args.t2_state is not None:
        state_payload = torch.load(args.t2_state, map_location='cpu', weights_only=False)
        config = CompiledSiteConfig.from_dict(state_payload['config'])
        head = CompiledSiteHead(config).to(engine.device)
        head.load_state_dict(state_payload['head'], strict=True)
        if state_payload.get('basis') is not None and bool(args.learn_basis):
            basis_module = create_learned_compiler_basis(engine, config.targets, config.rank).to(engine.device)
            basis_module.load_state_dict(state_payload['basis'], strict=True)
            adapter_id = basis_module.adapter_id
        else:
            adapter_id = create_compiler_adapter(engine, config.targets, config.rank)
    else:
        config = CompiledSiteConfig(
            layout=tuple(state_layout(sample_block)),
            targets=targets,
            rank=int(args.rank),
            adapter_inner_rank=int(args.inner_rank),
        )
        torch.manual_seed(int(args.seed))
        head = CompiledSiteHead(config).to(engine.device)
        if bool(args.learn_basis):
            basis_module = create_learned_compiler_basis(engine, targets, int(args.rank)).to(engine.device)
            adapter_id = basis_module.adapter_id
        else:
            adapter_id = create_compiler_adapter(engine, targets, int(args.rank))

    cfg = KBDistillConfig(
        steps=int(args.steps),
        lr=float(args.lr),
        basis_lr=float(args.basis_lr),
        weight_decay=float(args.weight_decay),
        clip_grad_norm=float(args.clip),
        temperature=float(args.temperature),
        kl_weight=float(args.kl_weight),
        ce_weight=float(args.ce_weight),
        adapter_distill_weight=float(args.adapter_distill_weight),
        use_topk_tail=bool(args.use_topk_tail),
        allow_unverified_teacher=bool(args.allow_unverified_teacher),
        kv=bool(args.kv),
        adapter=bool(args.adapter),
        batch_size=int(args.batch_size),
        seed=int(args.seed),
    )

    result = distill_compiled_site_from_kb_teacher(
        engine,
        head,
        train_items,
        adapter_id=adapter_id,
        basis_module=basis_module,
        confirm_items=confirm_items,
        cross_program_items=cross_items,
        config=cfg,
    )

    state_out = out / 'distilled-state.pt'
    torch.save({
        'head': {k: v.detach().cpu() for k, v in head.state_dict().items()},
        'basis': None if basis_module is None else {k: v.detach().cpu() for k, v in basis_module.state_dict().items()},
        'config': config.to_dict(),
        'adapter_id': adapter_id,
        'best_step': result.best_step,
        'best_loss': result.best_loss,
        'decoder_identity': dict(engine.native_identity),
        'teacher_manifest': str(args.teacher_manifest),
        'program_id': args.program_id or train_samples[0].program_id,
    }, state_out)

    release_result = None
    gate_passed = (result.eval_report is not None and result.eval_report.passed)
    if bool(args.export_release) and (gate_passed or bool(args.export_unverified_release)):
        release_result = compile_release(
            engine,
            head,
            adapter_id=adapter_id,
            init_block=sample_block,
            basis_module=basis_module,
            out=out / 'release',
            site_id=(args.program_id or train_samples[0].program_id),
            provenance={
                'kind': 'kb-teacher-distill',
                'teacher_manifest': str(args.teacher_manifest),
                'program_id': args.program_id or train_samples[0].program_id,
                'scope': train_samples[0].scope,
                'overlay_sha256': train_samples[0].overlay_sha256,
            },
        )

    report = {
        'program_id': args.program_id or train_samples[0].program_id,
        'decoder_identity': dict(engine.native_identity),
        'steps': len(result.history),
        'best_step': result.best_step,
        'best_loss': result.best_loss,
        'first_step': None if not result.history else vars(result.history[0]),
        'last_step': None if not result.history else vars(result.history[-1]),
        'eval_report': None if result.eval_report is None else result.eval_report.to_dict(),
        'state_path': str(state_out),
        'release_exported': release_result is not None,
    }
    (out / 'report.json').write_text(json.dumps(report, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    return report


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    report = run_cli(args)
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
