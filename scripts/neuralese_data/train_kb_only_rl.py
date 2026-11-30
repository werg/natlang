#!/usr/bin/env python3
"""Frozen-decoder Variational KB-Only RL driver (Stage 2 of the Variational KB Pipeline).

Updates stored ``ScopedExperienceKB`` entries' variational posteriors ``(mu, log_sigma, key)`` purely from
execution outcomes using forward-only clipped GRPO (ZERO backprop through the frozen 1.7B decoder!), then
optionally distills accepted entry improvements back into the KB writer via variational M-step reproduction
(``KL(q_entry || q_writer)``).

Expected JSONL rollout format (one line per rollout):
  {
    "scope": "fn:...",
    "record_id": "...",
    "group": "task-123",
    "reward": 1.0,
    "z_sample": [float, ...],          # [D_v] latent sampled during forward serving
    "old_log_q": -123.45,              # exact log q_old(z_sample) recorded at rollout time
    "query_key": [float, ...],         # optional [D_k] for contrastive key / retrieval RL
    "retrieved_indices": [0, 2],       # optional without-replacement indices for stochastic retrieval RL
    "old_ret_log_p": -1.23             # optional Plackett-Luce log-prob at rollout time
  }
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict
from pathlib import Path

import torch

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
    cfg: KBForwardGRPOConfig = KBForwardGRPOConfig(),
    default_log_sigma: float = -2.0,
) -> dict:
    """Group rollouts by ``(scope, record_id)`` and run forward-only variational GRPO on each entry."""
    by_entry: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for r in rollouts:
        by_entry[(str(r['scope']), str(r['record_id']))].append(r)

    updated = 0
    skipped_missing = 0
    skipped_zero_spread = 0
    entry_reports: list[dict] = []

    for (scope, rid), items in sorted(by_entry.items()):
        fetched = kb.kb.fetch_records([record_key(scope, rid)], scope=scope)
        if not fetched:
            skipped_missing += 1
            continue
        rec = fetched[0]
        var_info = kb.get_entry_variational(scope, rid)
        mu0 = rec.value.detach().float().clone()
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

        mu = mu0.clone().requires_grad_(True)
        ls = ls0.clone().requires_grad_(True)
        opt = torch.optim.AdamW([
            {'params': [mu], 'lr': float(lr), 'weight_decay': 0.0},
            {'params': [ls], 'lr': float(sigma_lr), 'weight_decay': 0.0},
        ])
        parsed = []
        for it in items:
            parsed.append({
                'group': str(it.get('group', 'default')),
                'reward': float(it['reward']),
                'z_sample': torch.tensor(it['z_sample'], dtype=torch.float32),
                'old_log_q': float(it['old_log_q']),
                **(
                    {
                        'retrieved_indices': torch.tensor(it['retrieved_indices'], dtype=torch.long),
                        'old_ret_log_p': float(it.get('old_ret_log_p', 0.0)),
                    }
                    if it.get('retrieved_indices') is not None else {}
                ),
            })

        last_stats: dict[str, float] = {}
        for _ in range(max(1, int(steps_per_entry))):
            last_stats = kb_forward_only_grpo_step(
                mu, ls, opt, parsed,
                prior_mu=prior_mu, prior_log_sigma=prior_ls, cfg=cfg,
            )
            if last_stats.get('skipped_zero_spread', 0.0) > 0.5:
                break

        if last_stats.get('skipped_zero_spread', 0.0) > 0.5:
            skipped_zero_spread += 1
            continue

        upd = kb.update_entry_payload(
            scope, rid,
            new_value=mu.detach().cpu(),
            new_log_sigma=ls.detach().cpu(),
            mark_drifted=True,
        )
        updated += 1
        entry_reports.append({
            'scope': scope,
            'record_id': rid,
            'rollouts': len(parsed),
            'drift_norm': round(float(upd['drift_norm']), 6),
            **{k: round(float(v), 6) for k, v in last_stats.items()},
        })

    return {
        'entries_seen': len(by_entry),
        'entries_updated': updated,
        'skipped_missing': skipped_missing,
        'skipped_zero_spread': skipped_zero_spread,
        'entries': entry_reports,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Frozen-decoder Variational KB-Only Forward GRPO trainer')
    parser.add_argument('--kb', type=Path, required=True, help='ScopedExperienceKB SQLite database path')
    parser.add_argument('--rollouts', type=Path, required=True, help='JSONL file of variational KB rollout outcomes')
    parser.add_argument('--known-tasks', type=Path, default=None,
                        help='Optional JSONL/txt of admitted task IDs (defaults to tasks already stored in --kb)')
    parser.add_argument('--key-dim', type=int, default=128)
    parser.add_argument('--value-dim', type=int, default=256)
    parser.add_argument('--steps-per-entry', type=int, default=4)
    parser.add_argument('--lr', type=float, default=0.03)
    parser.add_argument('--sigma-lr', type=float, default=0.01)
    parser.add_argument('--clip-eps', type=float, default=0.2)
    parser.add_argument('--kl-beta', type=float, default=0.02)
    parser.add_argument('--entropy-bonus', type=float, default=1e-4)
    parser.add_argument('--out', type=Path, default=None, help='Optional JSON summary output path')
    args = parser.parse_args(argv)

    import sqlite3
    known: set[str] = set()
    if args.known_tasks is not None and args.known_tasks.is_file():
        for line in args.known_tasks.read_text(encoding='utf-8').splitlines():
            s = line.strip()
            if not s:
                continue
            if s.startswith('{'):
                known.add(str(json.loads(s)['id']))
            else:
                known.add(s)
    elif args.kb.is_file():
        conn = sqlite3.connect(str(args.kb))
        try:
            if conn.execute("SELECT 1 FROM sqlite_master WHERE name='record_tasks'").fetchone():
                known.update(str(r[0]) for r in conn.execute('SELECT DISTINCT task_id FROM record_tasks'))
        finally:
            conn.close()

    rollouts = _load_rollouts(args.rollouts)
    cfg = KBForwardGRPOConfig(
        clip_eps=args.clip_eps,
        kl_beta=args.kl_beta,
        entropy_bonus=args.entropy_bonus,
    )
    with ScopedExperienceKB(
        args.kb,
        admission=HeldAdmission(known=frozenset(known), excluded=frozenset()),
        key_dim=args.key_dim,
        value_dim=args.value_dim,
    ) as kb:
        summary = run_kb_only_forward_grpo(
            kb, rollouts,
            steps_per_entry=args.steps_per_entry,
            lr=args.lr,
            sigma_lr=args.sigma_lr,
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
