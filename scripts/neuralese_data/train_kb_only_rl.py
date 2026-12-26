#!/usr/bin/env python3
"""Frozen-decoder Variational KB-Only RL driver (Stage 2 of the Variational KB Pipeline).

Updates stored ``ScopedExperienceKB`` entries' variational posteriors ``(mu, log_sigma, key)`` purely from
execution outcomes using forward-only clipped GRPO (ZERO backprop through the frozen 1.7B decoder!), then
optionally distills accepted entry improvements back into the KB writer via variational M-step reproduction
(``KL(q_entry || q_writer)``).

Expected JSONL rollout format (one line per rollout; produced directly by ``PerCallNeuralHKBCompiler`` /
``POST /v1/natlang/compile-site`` with ``sample_variational=True`` and optional ``sample_retrieval=True``):
  {
    "scope": "fn:...",
    "split": "student_train",
    "record_id": "...",
    "group": "task-123",
    "reward": 1.0,
    "z_sample": [float, ...],          # [D_v] latent sampled during forward serving
    "old_log_q": -123.45,              # exact log q_old(z_sample) recorded at rollout time
    "query_key": [float, ...],         # optional [D_k] for contrastive key / retrieval RL
    "candidate_keys": [[float, ...]],  # optional [N, D_k] candidate keys scored during stochastic retrieval
    "retrieved_indices": [0, 2],       # optional without-replacement indices for stochastic retrieval RL
    "entry_candidate_idx": 0,          # optional index of this entry inside candidate_keys (trains entry.key!)
    "old_ret_log_p": -1.23,            # required for stochastic retrieval replay
    "retrieval_temperature": 0.25    # rollout sampling law; legacy archives use the run setting
  }
"""
from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from pathlib import Path

import torch
import torch.nn.functional as F

from natlang_neuralese.compiler.hkb_bridge import HeldAdmission, ScopedExperienceKB, record_key
from natlang_neuralese.compiler.hkb_em import (
    KBForwardGRPOConfig,
    ReproductionConfig,
    kb_forward_only_grpo_step,
    reproduction_step,
)
from natlang_neuralese.compiler.variational_kb import clamp_log_sigma
from natlang_neuralese.serve.fwem_memory import (
    FixedReadWarmupSchedule,
    select_memory_adaptation_params,
)


def _load_rollouts(path: Path) -> list[dict]:
    rows = []
    with path.open('r', encoding='utf-8') as handle:
        for line in handle:
            s = line.strip()
            if s:
                rows.append(json.loads(s))
    return rows


def _writer_query_parameters(
    writer,
    *,
    freeze_backbone_mlp: bool = True,
    warmup_fixed_reads: bool = False,
) -> list[torch.nn.Parameter]:
    """Parameters of ``writer`` participating in query encoding (``query_encoder`` + ``query_pool``, or full trunk).

    When ``freeze_backbone_mlp=True`` (FWEM default), freezes any backbone FFN/MLP weights on
    ``writer`` so adaptation updates only attention/conv/routing + KB/query/gate projections.
    """
    if freeze_backbone_mlp or warmup_fixed_reads:
        select_memory_adaptation_params(
            writer,
            freeze_backbone_mlp=freeze_backbone_mlp,
            warmup_fixed_reads=warmup_fixed_reads,
            apply_freeze=True,
        )
    if hasattr(writer, 'query_encoder'):
        params = list(writer.query_encoder.parameters())
        if hasattr(writer, 'query_pool') and isinstance(writer.query_pool, torch.nn.Parameter):
            params.append(writer.query_pool)
        return [p for p in params if p.requires_grad]
    return [p for p in writer.parameters() if p.requires_grad]


def run_kb_only_forward_grpo(
    kb: ScopedExperienceKB,
    rollouts: list[dict],
    *,
    steps_per_entry: int = 4,
    lr: float = 0.03,
    sigma_lr: float = 0.01,
    key_lr: float = 0.01,
    query_lr: float = 1e-4,
    train_retrieval: bool = True,
    max_kl_drift: float = 5.0,
    cfg: KBForwardGRPOConfig = KBForwardGRPOConfig(),
    default_log_sigma: float = -1.4,
    query_projector=None,
    writer=None,
    engine=None,
    record_outcomes: bool = True,
    baseline_reward: float | None = None,
    repro_steps: int = 0,
    repro_lr: float = 1e-4,
    repro_cfg: ReproductionConfig | None = None,
    freeze_backbone_mlp: bool = True,
    warmup_fixed_reads: int = 0,
) -> dict:
    """Group rollouts by ``(scope, record_id)`` and run forward-only variational GRPO on ``(mu, log_sigma, key)``,
    optional Plackett-Luce query RL into ``query_projector`` / ``writer``, counterfactual ``kb.record_outcomes(...)``
    for ``NatlangLibrarian``, and optional Wake-Sleep M-step ``reproduction_step``."""
    from natlang_neuralese.compiler.kb_overlay import training_split
    excluded = kb.admission.excluded
    for r in rollouts:
        training_split(r.get('split'))
        if not math.isfinite(float(r['reward'])):
            raise ValueError('KB training requires a finite reward.')
        tid = str(r.get('task_id') or r.get('group') or '')
        if any(str(r.get(key) or '') in excluded for key in ('task_id', 'group', 'workflow_id')):
            raise ValueError(f'refusing held rollout task {tid!r} in KB-only RL')
        if train_retrieval and r.get('retrieved_indices') is not None:
            old_ret_log_p = r.get('old_ret_log_p')
            if old_ret_log_p is None or not math.isfinite(float(old_ret_log_p)):
                raise ValueError(f'KB retrieval rollout for {tid!r} requires finite old_ret_log_p')
            temperature = float(r.get('retrieval_temperature', cfg.retrieval_temperature))
            if not math.isfinite(temperature) or temperature <= 0.0:
                raise ValueError(f'KB retrieval rollout for {tid!r} requires positive finite retrieval_temperature')

    # Compute per-group baseline rewards for counterfactual outcome tracking
    group_rewards: dict[str, list[float]] = defaultdict(list)
    for r in rollouts:
        group_rewards[str(r.get('group', 'default'))].append(float(r['reward']))

    by_entry: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for r in rollouts:
        by_entry[(str(r['scope']), str(r['record_id']))].append(r)

    updated = 0
    skipped_missing = 0
    skipped_zero_spread = 0
    skipped_kl_cap = 0
    outcomes_recorded = 0
    query_updates = 0
    entry_reports: list[dict] = []
    warmup_schedule = FixedReadWarmupSchedule(warmup_steps=max(0, int(warmup_fixed_reads)))
    frozen_mlp_count = 0
    if freeze_backbone_mlp and engine is not None:
        shared = getattr(engine, 'shared_model', None)
        if isinstance(shared, torch.nn.Module):
            _, eng_rep = select_memory_adaptation_params(
                shared,
                freeze_backbone_mlp=True,
                warmup_fixed_reads=warmup_schedule.is_warmup(0),
                apply_freeze=True,
                return_report=True,
            )
            frozen_mlp_count += int(eng_rep['frozen_mlp_count'])

    for entry_idx, ((scope, rid), items) in enumerate(sorted(by_entry.items())):
        in_warmup = warmup_schedule.is_warmup(entry_idx)
        fetched = kb.kb.fetch_records([record_key(scope, rid)], scope=scope)
        if not fetched:
            skipped_missing += 1
            continue
        if record_outcomes:
            for it in items:
                grp = str(it.get('group', 'default'))
                rew = float(it['reward'])
                if baseline_reward is not None:
                    base_r = float(baseline_reward)
                else:
                    g_rews = group_rewards.get(grp) or []
                    base_r = (sum(g_rews) / len(g_rews)) if len(g_rews) >= 2 else 0.5
                kb.record_outcomes([(scope, rid)], reward=rew, baseline_reward=base_r)
                outcomes_recorded += 1
        rec = fetched[0]
        var_info = kb.get_entry_variational(scope, rid)
        mu0 = rec.value.detach().float().clone()
        key0 = F.normalize(rec.key.detach().float().clone(), dim=-1)
        ls0 = (
            clamp_log_sigma(var_info['log_sigma'].detach().float().clone())
            if (var_info is not None and var_info['log_sigma'] is not None)
            else torch.full_like(mu0, float(default_log_sigma))
        )
        prior_mu = (
            var_info['prior_mu'].detach().float().clone()
            if (var_info is not None and var_info['prior_mu'] is not None)
            else mu0.clone()
        )
        prior_ls = (
            clamp_log_sigma(var_info['prior_log_sigma'].detach().float().clone())
            if (var_info is not None and var_info['prior_log_sigma'] is not None)
            else ls0.clone()
        )

        parsed = []
        has_variational_signal = False
        has_retrieval_signal = False
        has_query_taps = False
        has_query_text = False
        for it in items:
            raw_old_log_q = it.get('old_log_q')
            sampled_var = bool(it.get('sample_variational', True)) and (raw_old_log_q is not None)
            row_dict = {
                'group': str(it.get('group', 'default')),
                'reward': float(it['reward']),
                'sample_variational': sampled_var,
                'z_sample': torch.tensor(it['z_sample'], dtype=torch.float32),
                'old_log_q': float(raw_old_log_q) if sampled_var else None,
            }
            if sampled_var:
                has_variational_signal = True
            if it.get('query_taps') is not None:
                row_dict['query_taps'] = it['query_taps']
                has_query_taps = True
            if it.get('query_text'):
                row_dict['query_text'] = str(it['query_text'])
                has_query_text = True
            if (
                train_retrieval
                and it.get('retrieved_indices') is not None
                and (it.get('query_key') is not None or it.get('query_taps') is not None or it.get('query_text'))
                and it.get('candidate_keys') is not None
            ):
                if it.get('query_key') is not None:
                    row_dict['query_key'] = torch.tensor(it['query_key'], dtype=torch.float32)
                row_dict['candidate_keys'] = torch.tensor(it['candidate_keys'], dtype=torch.float32)
                row_dict['retrieved_indices'] = torch.tensor(it['retrieved_indices'], dtype=torch.long)
                row_dict['old_ret_log_p'] = float(it['old_ret_log_p'])
                if 'retrieval_temperature' in it:
                    row_dict['retrieval_temperature'] = float(it['retrieval_temperature'])
                if it.get('entry_candidate_idx') is not None:
                    row_dict['entry_candidate_idx'] = int(it['entry_candidate_idx'])
                has_retrieval_signal = True
            parsed.append(row_dict)

        if not has_variational_signal and not (train_retrieval and has_retrieval_signal):
            skipped_zero_spread += 1
            continue

        mu = mu0.clone().requires_grad_(has_variational_signal)
        ls = ls0.clone().requires_grad_(has_variational_signal)
        key_param = key0.clone().requires_grad_(True) if (train_retrieval and has_retrieval_signal) else None
        param_groups: list[dict] = []
        if has_variational_signal:
            param_groups.append({'params': [mu], 'lr': float(lr), 'weight_decay': 0.0})
            param_groups.append({'params': [ls], 'lr': float(sigma_lr), 'weight_decay': 0.0})
        if key_param is not None:
            param_groups.append({'params': [key_param], 'lr': float(key_lr), 'weight_decay': 0.0})

        query_fn = None
        trained_query_params: list[torch.nn.Parameter] = []
        if train_retrieval and has_retrieval_signal:
            if query_projector is not None and has_query_taps:
                q_params = select_memory_adaptation_params(
                    query_projector,
                    freeze_backbone_mlp=bool(freeze_backbone_mlp),
                    warmup_fixed_reads=in_warmup,
                    apply_freeze=True,
                )
                if q_params:
                    qp_dev = q_params[0].device
                    param_groups.append({'params': q_params, 'lr': float(query_lr), 'weight_decay': 0.0})
                    trained_query_params = q_params

                    def _nqp_query(r: dict) -> torch.Tensor | None:
                        taps_raw = r.get('query_taps')
                        if taps_raw is None:
                            return None
                        taps_t = [
                            torch.as_tensor(t, dtype=torch.float32, device=qp_dev).reshape(1, -1)
                            for t in taps_raw
                        ]
                        return query_projector(taps_t)[0]

                    query_fn = _nqp_query
            elif writer is not None and engine is not None and has_query_text:
                q_params = _writer_query_parameters(
                    writer,
                    freeze_backbone_mlp=bool(freeze_backbone_mlp),
                    warmup_fixed_reads=in_warmup,
                )
                if q_params:
                    param_groups.append({'params': q_params, 'lr': float(query_lr), 'weight_decay': 0.0})
                    trained_query_params = q_params

                    def _writer_query(r: dict) -> torch.Tensor | None:
                        qt = r.get('query_text')
                        if not qt:
                            return None
                        return writer.encode_query_texts(engine, [str(qt)])[0]

                    query_fn = _writer_query

        # Snapshot shared query weights before stepping so a rejected entry (KL drift cap / zero spread)
        # rolls back shared query projector / writer mutations atomically.
        saved_query_params = [p.detach().clone() for p in trained_query_params]
        opt = torch.optim.AdamW(param_groups)

        def _rollback_query_params() -> None:
            if trained_query_params:
                with torch.no_grad():
                    for p, orig in zip(trained_query_params, saved_query_params):
                        p.copy_(orig)

        last_stats: dict[str, float] = {}
        entry_query_grad_seen = False
        for _ in range(max(1, int(steps_per_entry))):
            last_stats = kb_forward_only_grpo_step(
                mu, ls, opt, parsed,
                prior_mu=prior_mu, prior_log_sigma=prior_ls,
                entry_key=key_param, query_fn=query_fn, cfg=cfg,
            )
            if trained_query_params and any(
                p.grad is not None and float(p.grad.detach().abs().sum().item()) > 0.0
                for p in trained_query_params
            ):
                entry_query_grad_seen = True
            if last_stats.get('skipped_zero_spread', 0.0) > 0.5:
                break

        if last_stats.get('skipped_zero_spread', 0.0) > 0.5:
            _rollback_query_params()
            skipped_zero_spread += 1
            continue
        if has_variational_signal and float(max_kl_drift) > 0.0:
            from natlang_neuralese.compiler.variational_kb import kl_divergence
            step_kl = float(kl_divergence(
                mu.detach().unsqueeze(0), ls.detach().unsqueeze(0),
                prior_mu=mu0.unsqueeze(0), prior_log_sigma=ls0.unsqueeze(0),
                reduction='mean', dim_reduction='mean',
            ).item())
            if step_kl > float(max_kl_drift):
                _rollback_query_params()
                skipped_kl_cap += 1
                continue

        upd = kb.update_entry_payload(
            scope, rid,
            new_value=mu.detach().cpu() if has_variational_signal else mu0.cpu(),
            new_key=None if key_param is None else F.normalize(key_param.detach().cpu(), dim=-1),
            new_log_sigma=ls.detach().cpu() if has_variational_signal else ls0.cpu(),
            mark_drifted=True,
        )
        updated += 1
        if entry_query_grad_seen:
            query_updates += 1
        entry_reports.append({
            'scope': scope,
            'record_id': rid,
            'rollouts': len(parsed),
            'key_updated': bool(key_param is not None),
            'query_updated': bool(entry_query_grad_seen),
            'drift_norm': round(float(upd['drift_norm']), 6),
            **{k: round(float(v), 6) for k, v in last_stats.items()},
        })

    repro_report = None
    if updated > 0 and writer is not None and engine is not None and int(repro_steps) > 0:
        w_params = select_memory_adaptation_params(
            writer,
            freeze_backbone_mlp=bool(freeze_backbone_mlp),
            warmup_fixed_reads=False,
            apply_freeze=True,
        )
        if w_params:
            repro_opt = torch.optim.AdamW(w_params, lr=float(repro_lr))
            eff_repro_cfg = repro_cfg if repro_cfg is not None else ReproductionConfig(steps=int(repro_steps))
            repro_report = reproduction_step(writer, engine, repro_opt, kb, cfg=eff_repro_cfg)

    out = {
        'entries_seen': len(by_entry),
        'entries_updated': updated,
        'skipped_missing': skipped_missing,
        'skipped_zero_spread': skipped_zero_spread,
        'skipped_kl_cap': skipped_kl_cap,
        'outcomes_recorded': outcomes_recorded,
        'query_updates': query_updates,
        'freeze_backbone_mlp': bool(freeze_backbone_mlp),
        'warmup_fixed_reads': int(warmup_fixed_reads),
        'frozen_mlp_count': frozen_mlp_count,
        'entries': entry_reports,
    }
    if repro_report is not None:
        out['reproduction'] = repro_report
    return out


def _build_admission(
    kb_path: Path,
    *,
    rollouts: list[dict],
    admission_rows: Path | None,
    known_tasks: Path | None,
    held_manifest: Path | list[Path] | None,
    unsafe_skip_held_check: bool,
) -> HeldAdmission:
    manifests: list[Path] = (
        [Path(m) for m in held_manifest if m is not None]
        if isinstance(held_manifest, (list, tuple))
        else ([Path(held_manifest)] if held_manifest is not None else [])
    )
    if admission_rows is not None:
        if len(manifests) <= 1:
            return HeldAdmission.from_rows(admission_rows, manifests[0] if manifests else None)
        merged_known: set[str] = set()
        merged_excl: set[str] = set()
        for m in manifests:
            adm = HeldAdmission.from_rows(admission_rows, m)
            merged_known.update(adm.known)
            merged_excl.update(adm.excluded)
        return HeldAdmission(known=frozenset(merged_known), excluded=frozenset(merged_excl))
    import sqlite3
    known: set[str] = set()
    if known_tasks is not None and known_tasks.is_file():
        for line in known_tasks.read_text(encoding='utf-8').splitlines():
            s = line.strip()
            if not s:
                continue
            if s.startswith('{'):
                known.add(str(json.loads(s)['id']))
            else:
                known.add(s)
    elif kb_path.is_file():
        conn = sqlite3.connect(str(kb_path))
        try:
            if conn.execute("SELECT 1 FROM sqlite_master WHERE name='record_tasks'").fetchone():
                known.update(str(r[0]) for r in conn.execute('SELECT DISTINCT task_id FROM record_tasks'))
        finally:
            conn.close()
    if unsafe_skip_held_check:
        excluded: frozenset[str] = frozenset()
    else:
        from natlang_neuralese.rl import held_eval
        rollout_ids = {str(r.get('task_id') or r.get('group') or '') for r in rollouts} - {''}
        cases = [{'id': tid} for tid in sorted(known | rollout_ids)]
        excl_acc: set[str] = set()
        for m in (manifests or [None]):
            excl_acc.update(held_eval.training_exclusion_ids(cases, m))
        excluded = frozenset(excl_acc)
    return HeldAdmission(known=frozenset(known), excluded=excluded)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Frozen-decoder Variational KB-Only Forward GRPO trainer')
    parser.add_argument('--kb', type=Path, required=True, help='ScopedExperienceKB SQLite database path')
    parser.add_argument('--rollouts', type=Path, required=True, help='JSONL file of variational KB rollout outcomes')
    parser.add_argument('--admission-rows', type=Path, default=None,
                        help='Pool rows JSONL for full fail-closed HeldAdmission.from_rows closure')
    parser.add_argument('--held-manifest', action='append', type=Path, default=None,
                        help='Optional held-eval manifest.json (repeatable; defaults to canonical held-v3 exclusion set)')
    parser.add_argument('--known-tasks', type=Path, default=None,
                        help='Optional JSONL/txt of admitted task IDs when --admission-rows is omitted')
    parser.add_argument('--unsafe-skip-held-check', action='store_true', default=False,
                        help='Opt-out for isolated offline tests without a local held manifest on disk')
    parser.add_argument('--key-dim', type=int, default=128)
    parser.add_argument('--value-dim', type=int, default=256)
    parser.add_argument('--steps-per-entry', type=int, default=4)
    parser.add_argument('--lr', type=float, default=0.03)
    parser.add_argument('--sigma-lr', type=float, default=0.01)
    parser.add_argument('--key-lr', type=float, default=0.01)
    parser.add_argument('--query-lr', type=float, default=1e-4)
    parser.add_argument('--query-projector', type=Path, default=None,
                        help='Optional NativeQueryProjector checkpoint (.pt) to update via Plackett-Luce retrieval RL')
    parser.add_argument('--query-projector-out', type=Path, default=None,
                        help='Output path for updated NativeQueryProjector (defaults to updating --query-projector in place)')
    parser.add_argument('--train-retrieval', action=argparse.BooleanOptionalAction, default=True,
                        help='Plackett-Luce retrieval key/query RL when rollouts carry candidate_keys (default: on; --no-train-retrieval to disable)')
    parser.add_argument('--no-record-outcomes', action='store_true', default=False,
                        help='Opt-out: skip calling kb.record_outcomes(...) on scored rollouts')
    parser.add_argument('--baseline-reward', type=float, default=None,
                        help='Explicit counterfactual baseline reward for kb.record_outcomes (default: per-group mean)')
    parser.add_argument('--clip-eps', type=float, default=0.2)
    parser.add_argument('--kl-beta', type=float, default=0.02)
    parser.add_argument('--max-kl-drift', type=float, default=5.0,
                        help='Reject entry update if posterior KL drift exceeds this cap in nats (<=0: disable)')
    parser.add_argument('--entropy-bonus', type=float, default=1e-4)
    parser.add_argument('--retrieval-temperature', type=float, default=0.25)
    parser.add_argument(
        '--freeze-backbone-mlp',
        action=argparse.BooleanOptionalAction,
        default=True,
        help='Freeze backbone FFN/MLP weights during memory adaptation so facts cannot be memorized in MLPs (default: on; --no-freeze-backbone-mlp to disable)',
    )
    parser.add_argument(
        '--warmup-fixed-reads',
        type=int,
        default=0,
        help='Number of initial entries/steps held in fixed-read warmup before unlocking learned read gates (default: 0)',
    )
    parser.add_argument('--out', type=Path, default=None, help='Optional JSON summary output path')
    args = parser.parse_args(argv)

    rollouts = _load_rollouts(args.rollouts)
    admission = _build_admission(
        args.kb,
        rollouts=rollouts,
        admission_rows=args.admission_rows,
        known_tasks=args.known_tasks,
        held_manifest=args.held_manifest,
        unsafe_skip_held_check=bool(args.unsafe_skip_held_check),
    )
    query_projector = None
    qp_ckpt = None
    if args.query_projector is not None:
        from natlang_neuralese.compiler.native_query import NativeQueryProjector
        qp_ckpt = torch.load(args.query_projector, map_location='cpu', weights_only=True)
        query_projector = NativeQueryProjector(
            tap_dims=tuple(qp_ckpt['tap_dims']),
            key_dim=int(qp_ckpt['key_dim']),
            hidden_dim=int(qp_ckpt['hidden_dim']),
            tap_source=str(qp_ckpt.get('tap_source', 'state')),
            tap_names=tuple(qp_ckpt.get('tap_names') or ()),
        )
        query_projector.load_state_dict(qp_ckpt['state_dict'], strict=True)
    cfg = KBForwardGRPOConfig(
        clip_eps=args.clip_eps,
        kl_beta=args.kl_beta,
        entropy_bonus=args.entropy_bonus,
        retrieval_temperature=args.retrieval_temperature,
    )
    with ScopedExperienceKB(
        args.kb,
        admission=admission,
        key_dim=args.key_dim,
        value_dim=args.value_dim,
    ) as kb:
        summary = run_kb_only_forward_grpo(
            kb, rollouts,
            steps_per_entry=args.steps_per_entry,
            lr=args.lr,
            sigma_lr=args.sigma_lr,
            key_lr=args.key_lr,
            query_lr=args.query_lr,
            train_retrieval=bool(args.train_retrieval),
            max_kl_drift=args.max_kl_drift,
            cfg=cfg,
            query_projector=query_projector,
            record_outcomes=not bool(args.no_record_outcomes),
            baseline_reward=args.baseline_reward,
            freeze_backbone_mlp=bool(args.freeze_backbone_mlp),
            warmup_fixed_reads=int(args.warmup_fixed_reads),
        )
    if query_projector is not None and qp_ckpt is not None and summary.get('query_updates', 0) > 0:
        save_path = args.query_projector_out or args.query_projector
        save_path.parent.mkdir(parents=True, exist_ok=True)
        updated_ckpt = dict(qp_ckpt)
        updated_ckpt['state_dict'] = {k: v.detach().cpu() for k, v in query_projector.state_dict().items()}
        tmp_path = Path(str(save_path) + '.tmp')
        torch.save(updated_ckpt, tmp_path)
        tmp_path.replace(save_path)
        summary['query_projector_saved'] = str(save_path)
    text = json.dumps(summary, indent=2, sort_keys=True)
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text + '\n', encoding='utf-8')
    print(text)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
