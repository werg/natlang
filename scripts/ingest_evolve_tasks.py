#!/usr/bin/env python3
"""Sync held_eval exclusions and build split-safe `tasks.json` manifests for `natlang evolve`.

Subcommands:
  sync-exclusions --domain DIR [--out FILE]
      Exports the repository's `held_eval.exclusion_ids()` into `<domain>/.natlang/exclusions.json`
      so `natlang evolve run` and `natlang evolve consolidate` automatically block held-out leakage.

  from-harbor --harbor-dir DIR --out tasks.json [--domain software-engineering] [--sandbox docker]
      Scans Harbor-style containerized task directories (containing `instruction.md` or `task.yaml`,
      a `workspace/` or `environment/` dir, and a `tests/` verifier dir), assigns deterministic
      source-group splits (`train`, `sanity`, `holdout`) respecting `held_eval.exclusion_ids()`,
      and writes a ready-to-run `tasks.json`.

  from-jsonl --input FILE.jsonl --out tasks.json [--domain software-engineering]
      Converts a normalized task JSONL file into split-safe `tasks.json` for `natlang evolve`.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))


def load_held_exclusions(manifest_paths: list[str] | None = None) -> tuple[set[str], list[str]]:
    ids: set[str] = set()
    sources: list[str] = []

    # 1. Tracked source-split test reservations in-repo
    reservations_path = REPO_ROOT / 'training' / 'source-split-reservations.json'
    if reservations_path.is_file():
        data = json.loads(reservations_path.read_text(encoding='utf-8'))
        for rec in data.get('records', []):
            if rec.get('split') in ('test', 'held', 'holdout', 'eval'):
                if rec.get('id'):
                    ids.add(str(rec['id']))
                for sid in rec.get('source_ids') or []:
                    if sid:
                        ids.add(str(sid))
        sources.append(str(reservations_path))

    # 2. Explicit or discovered held_eval manifests (e.g. ops/held-v3/manifest.json)
    candidates: list[Path] = [Path(p).resolve() for p in (manifest_paths or [])]
    if not candidates:
        for base in [REPO_ROOT / 'ops']:
            if base.is_dir():
                candidates.extend(sorted(base.glob('held*/manifest.json')))
        try:
            from natlang_neuralese.common import paths as nl_paths  # type: ignore

            for key in ('data_nvme', 'data_hdd'):
                root = nl_paths.root(key)
                for sub in (root / 'ops', root):
                    if sub.is_dir():
                        candidates.extend(sorted(sub.glob('held*/manifest.json')))
        except Exception:
            pass

    seen_paths: set[Path] = set()
    for mpath in candidates:
        if mpath in seen_paths:
            continue
        seen_paths.add(mpath)
        if not mpath.is_file():
            raise FileNotFoundError(f'Held manifest not found: {mpath}')
        from natlang_neuralese.rl.held_eval import exclusion_ids  # type: ignore

        found = exclusion_ids(mpath)
        ids.update(str(x) for x in found if x)
        sources.append(str(mpath))

    return ids, sources


def assign_group_split(
    source_group: str,
    task_id: str,
    excluded: set[str],
    sanity_ratio: float,
    holdout_ratio: float,
) -> str:
    if task_id in excluded or source_group in excluded:
        return 'holdout'
    digest = hashlib.sha256(f'natlang-evolve-split:{source_group}'.encode()).digest()
    bucket = int.from_bytes(digest[:4], 'big') / float(2**32)
    if bucket < holdout_ratio:
        return 'holdout'
    if bucket < holdout_ratio + sanity_ratio:
        return 'sanity'
    return 'train'


def cmd_sync_exclusions(args: argparse.Namespace) -> int:
    domain_root = Path(args.domain).resolve()
    out_path = Path(args.out).resolve() if args.out else domain_root / '.natlang' / 'exclusions.json'
    out_path.parent.mkdir(parents=True, exist_ok=True)
    ids_set, sources = load_held_exclusions(args.manifest)
    ids = sorted(ids_set)
    payload = {
        'schema': 'natlang.exclusions/v1',
        'count': len(ids),
        'sources': sources,
        'excludedIds': ids,
    }
    out_path.write_text(json.dumps(payload, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {len(ids)} held exclusion IDs from {len(sources)} source(s) to {out_path}')
    return 0


def cmd_from_harbor(args: argparse.Namespace) -> int:
    harbor_root = Path(args.harbor_dir).resolve()
    if not harbor_root.is_dir():
        raise SystemExit(f'Harbor directory does not exist: {harbor_root}')
    excluded, _ = load_held_exclusions(args.manifest)
    tasks: list[dict[str, Any]] = []

    for child in sorted(harbor_root.iterdir()):
        if not child.is_dir() or child.name.startswith('.'):
            continue
        inst_path = child / 'instruction.md'
        prompt = inst_path.read_text(encoding='utf-8').strip() if inst_path.is_file() else f'Solve task {child.name}'
        workspace_dir = child / 'workspace' if (child / 'workspace').is_dir() else child
        tests_dir = child / 'tests' if (child / 'tests').is_dir() else None
        task_id = child.name
        source_group = child.name.split('__')[0] if '__' in child.name else child.name
        split = assign_group_split(source_group, task_id, excluded, args.sanity_ratio, args.holdout_ratio)

        verifier_cmd = args.verifier_command
        if not verifier_cmd and tests_dir:
            if (tests_dir / 'test.sh').is_file():
                verifier_cmd = 'bash "$NATLANG_VERIFIER_DIR/test.sh"'
            else:
                verifier_cmd = 'pytest -q "$NATLANG_VERIFIER_DIR"'

        entry: dict[str, Any] = {
            'id': task_id,
            'domain': args.domain,
            'sourceGroup': source_group,
            'taskFamily': args.task_family or 'harbor-cli',
            'split': split,
            'prompt': prompt,
            'sourceDir': str(workspace_dir),
            'sandbox': args.sandbox,
        }
        if args.image:
            entry['dockerImage'] = args.image
        if tests_dir:
            entry['verifierDir'] = str(tests_dir)
        if verifier_cmd:
            entry['verifierCommand'] = verifier_cmd
        tasks.append(entry)

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(tasks, indent=2) + '\n', encoding='utf-8')
    counts = {s: sum(1 for t in tasks if t['split'] == s) for s in ('train', 'sanity', 'holdout')}
    print(f'Wrote {len(tasks)} tasks to {out_path} ({counts})')
    return 0


def cmd_from_jsonl(args: argparse.Namespace) -> int:
    in_path = Path(args.input).resolve()
    excluded, _ = load_held_exclusions(args.manifest)
    tasks: list[dict[str, Any]] = []
    for line in in_path.read_text(encoding='utf-8').splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        task_id = str(row['id'])
        source_group = str(row.get('sourceGroup') or row.get('repo') or task_id)
        explicit_split = row.get('split')
        if task_id in excluded or source_group in excluded:
            split = 'holdout'
        elif explicit_split in ('train', 'sanity', 'holdout'):
            split = explicit_split
        else:
            split = assign_group_split(source_group, task_id, excluded, args.sanity_ratio, args.holdout_ratio)
        row['domain'] = row.get('domain') or args.domain
        row['sourceGroup'] = source_group
        row['split'] = split
        tasks.append(row)

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(tasks, indent=2) + '\n', encoding='utf-8')
    counts = {s: sum(1 for t in tasks if t['split'] == s) for s in ('train', 'sanity', 'holdout')}
    print(f'Wrote {len(tasks)} tasks to {out_path} ({counts})')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='Ingest tasks and sync held exclusions for natlang evolve.')
    sub = parser.add_subparsers(dest='cmd', required=True)

    p_sync = sub.add_parser('sync-exclusions')
    p_sync.add_argument('--domain', required=True)
    p_sync.add_argument('--out', default='')
    p_sync.add_argument('--manifest', action='append', default=[])
    p_sync.set_defaults(func=cmd_sync_exclusions)

    p_harbor = sub.add_parser('from-harbor')
    p_harbor.add_argument('--harbor-dir', required=True)
    p_harbor.add_argument('--out', required=True)
    p_harbor.add_argument('--domain', default='software-engineering')
    p_harbor.add_argument('--task-family', default='harbor-cli')
    p_harbor.add_argument('--sandbox', choices=['git', 'docker'], default='docker')
    p_harbor.add_argument('--image', default='python:3.12-slim')
    p_harbor.add_argument('--verifier-command', default='')
    p_harbor.add_argument('--manifest', action='append', default=[])
    p_harbor.add_argument('--sanity-ratio', type=float, default=0.1)
    p_harbor.add_argument('--holdout-ratio', type=float, default=0.15)
    p_harbor.set_defaults(func=cmd_from_harbor)

    p_jsonl = sub.add_parser('from-jsonl')
    p_jsonl.add_argument('--input', required=True)
    p_jsonl.add_argument('--out', required=True)
    p_jsonl.add_argument('--domain', default='software-engineering')
    p_jsonl.add_argument('--manifest', action='append', default=[])
    p_jsonl.add_argument('--sanity-ratio', type=float, default=0.1)
    p_jsonl.add_argument('--holdout-ratio', type=float, default=0.15)
    p_jsonl.set_defaults(func=cmd_from_jsonl)

    args = parser.parse_args()
    return int(args.func(args))


if __name__ == '__main__':
    raise SystemExit(main())
