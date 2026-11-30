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
    "record_id": "...",
    "group": "task-123",
    "reward": 1.0,
    "z_sample": [float, ...],          # [D_v] latent sampled during forward serving
    "old_log_q": -123.45,              # exact log q_old(z_sample) recorded at rollout time
    "query_key": [float, ...],         # optional [D_k] for contrastive key / retrieval RL
    "candidate_keys": [[float, ...]],  # optional [N, D_k] candidate keys scored during stochastic retrieval
    "retrieved_indices": [0, 2],       # optional without-replacement indices for stochastic retrieval RL
    "entry_candidate_idx": 0,          # optional index of this entry inside candidate_keys (trains entry.key!)
    "old_ret_log_p": -1.23             # optional Plackett-Luce log-prob at rollout time
  }
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict
from pathlib import Path

import torch
import torch.nn.functional as F

from natlang_neuralese.compiler.hkb_bridge import HeldAdmission, ScopedExperienceKB, record_key
from natlang_neuralese.compiler.hkb_em import KBForwardGRPOConfig, kb_forward_only_grpo_step
from natlang_neuralese.compiler.variational_kb import clamp_log_sigma


def _load_rollouts(path: Path) -> list[dict]:
    rows = []
    with path.open('r', encoding='utf-8') as handle:
        for line in handle:
            s = line.strip()
            if s:
                rows.append(json.loads(s))
    return rows


def run_kb_only_forward_grpo(
    kb: ScopedExperienceKB,
    rollouts: list[dict],
    *,
    steps_per_entry: int = 4,
    lr: float = 0.03,
    sigma_lr: float = 0.01,
    key_lr: float = 0.01,
    train_retrieval: bool = True,
    max_kl_drift: float = 5.0,
    cfg: KBForwardGRPOConfig = KBForwardGRPOConfig(),
    default_log_sigma: float = -1.4,
) -> dict:
    """Group rollouts by ``(scope, record_id)`` and run forward-only variational GRPO on ``(mu, log_sigma, key)``."""
    excluded = kb.admission.excluded
    for r in rollouts:
        tid = str(r.get('task_id') or r.get('group') or '')
        if tid and tid in excluded:
            raise ValueError(f'refusing held rollout task {tid!r} in KB-only RL')

    by_entry: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for r in rollouts:
        by_entry[(str(r['scope']), str(r['record_id']))].append(r)

    updated = 0
    skipped_missing = 0
    skipped_zero_spread = 0
    skipped_kl_cap = 0
    entry_reports: list[dict] = []

    for (scope, rid), items in sorted(by_entry.items()):
        fetched = kb.kb.fetch_records([record_key(scope, rid)], scope=scope)
        if not fetched:
            skipped_missing += 1
            continue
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
        has_retrieval_signal = False
        for it in items:
            row_dict = {
                'group': str(it.get('group', 'default')),
                'reward': float(it['reward']),
                'z_sample': torch.tensor(it['z_sample'], dtype=torch.float32),
                'old_log_q': float(it['old_log_q']),
            }
            if (
                train_retrieval
                and it.get('retrieved_indices') is not None
                and it.get('query_key') is not None
                and it.get('candidate_keys') is not None
            ):
                row_dict['query_key'] = torch.tensor(it['query_key'], dtype=torch.float32)
                row_dict['candidate_keys'] = torch.tensor(it['candidate_keys'], dtype=torch.float32)
                row_dict['retrieved_indices'] = torch.tensor(it['retrieved_indices'], dtype=torch.long)
                row_dict['old_ret_log_p'] = float(it.get('old_ret_log_p', 0.0))
                if it.get('entry_candidate_idx') is not None:
                    row_dict['entry_candidate_idx'] = int(it['entry_candidate_idx'])
                has_retrieval_signal = True
            parsed.append(row_dict)

        mu = mu0.clone().requires_grad_(True)
        ls = ls0.clone().requires_grad_(True)
        key_param = key0.clone().requires_grad_(True) if (train_retrieval and has_retrieval_signal) else None
        param_groups = [
            {'params': [mu], 'lr': float(lr), 'weight_decay': 0.0},
            {'params': [ls], 'lr': float(sigma_lr), 'weight_decay': 0.0},
        ]
        if key_param is not None:
            param_groups.append({'params': [key_param], 'lr': float(key_lr), 'weight_decay': 0.0})
        opt = torch.optim.AdamW(param_groups)

        last_stats: dict[str, float] = {}
        for _ in range(max(1, int(steps_per_entry))):
            last_stats = kb_forward_only_grpo_step(
                mu, ls, opt, parsed,
                prior_mu=prior_mu, prior_log_sigma=prior_ls,
                entry_key=key_param, cfg=cfg,
            )
            if last_stats.get('skipped_zero_spread', 0.0) > 0.5:
                break

        if last_stats.get('skipped_zero_spread', 0.0) > 0.5:
            skipped_zero_spread += 1
            continue
        if float(max_kl_drift) > 0.0:
            from natlang_neuralese.compiler.variational_kb import kl_divergence
            step_kl = float(kl_divergence(
                mu.detach().unsqueeze(0), ls.detach().unsqueeze(0),
                prior_mu=mu0.unsqueeze(0), prior_log_sigma=ls0.unsqueeze(0),
                reduction='mean', dim_reduction='mean',
            ).item())
            if step_kl > float(max_kl_drift):
                skipped_kl_cap += 1
                continue

        upd = kb.update_entry_payload(
            scope, rid,
            new_value=mu.detach().cpu(),
            new_key=None if key_param is None else F.normalize(key_param.detach().cpu(), dim=-1),
            new_log_sigma=ls.detach().cpu(),
            mark_drifted=True,
        )
        updated += 1
        entry_reports.append({
            'scope': scope,
            'record_id': rid,
            'rollouts': len(parsed),
            'key_updated': bool(key_param is not None),
            'drift_norm': round(float(upd['drift_norm']), 6),
            **{k: round(float(v), 6) for k, v in last_stats.items()},
        })

    return {
        'entries_seen': len(by_entry),
        'entries_updated': updated,
        'skipped_missing': skipped_missing,
        'skipped_zero_spread': skipped_zero_spread,
        'skipped_kl_cap': skipped_kl_cap,
        'entries': entry_reports,
    }


def _build_admission(
    kb_path: Path,
    *,
    rollouts: list[dict],
    admission_rows: Path | None,
    known_tasks: Path | None,
    held_manifest: Path | None,
    unsafe_skip_held_check: bool,
) -> HeldAdmission:
    if admission_rows is not None:
        return HeldAdmission.from_rows(admission_rows, held_manifest)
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
        excluded = frozenset(held_eval.training_exclusion_ids(cases, held_manifest))
    return HeldAdmission(known=frozenset(known), excluded=excluded)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Frozen-decoder Variational KB-Only Forward GRPO trainer')
    parser.add_argument('--kb', type=Path, required=True, help='ScopedExperienceKB SQLite database path')
    parser.add_argument('--rollouts', type=Path, required=True, help='JSONL file of variational KB rollout outcomes')
    parser.add_argument('--admission-rows', type=Path, default=None,
                        help='Pool rows JSONL for full fail-closed HeldAdmission.from_rows closure')
    parser.add_argument('--held-manifest', type=Path, default=None,
                        help='Optional held-eval manifest.json (defaults to canonical held-v3 exclusion set)')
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
    parser.add_argument('--no-train-retrieval', action='store_true', default=False,
                        help='Opt-out: disable Plackett-Luce retrieval key RL even when rollouts carry candidate_keys')
    parser.add_argument('--clip-eps', type=float, default=0.2)
    parser.add_argument('--kl-beta', type=float, default=0.02)
    parser.add_argument('--max-kl-drift', type=float, default=5.0,
                        help='Reject entry update if posterior KL drift exceeds this cap in nats (<=0: disable)')
    parser.add_argument('--entropy-bonus', type=float, default=1e-4)
    parser.add_argument('--retrieval-temperature', type=float, default=0.2)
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
            train_retrieval=not bool(args.no_train_retrieval),
            max_kl_drift=args.max_kl_drift,
            cfg=cfg,
        )
    text = json.dumps(summary, indent=2, sort_keys=True)
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text + '\n', encoding='utf-8')
    print(text)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
