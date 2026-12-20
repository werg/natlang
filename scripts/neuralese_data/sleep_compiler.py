#!/usr/bin/env python3
"""Autonomous Background Sleep Compiler for living NatLang domains (`domains/<domain>`).

Implements the Disk-Backed MoE + Sleep Consolidation loop with strict fail-closed held-out isolation:
  1. Scans completed `natlang evolve` run directories (`--run-dir` repeatable and/or `--runs-glob`),
     dropping every non-`train` record and every task/source-group colliding with `held-v2/v3/v4`
     manifests, `training/source-split-reservations.json`, or domain/extra `exclusions.json`.
  2. Groups verified passing executor episodes and verified OPSD repair episodes by mounted
     domain package (`packages/<pkg>`).
  3. Identifies every package with `>= --min-package-episodes` (default 10) verified episodes that
     lacks fresh package weights or whose verified episode count grew by `>= --growth-threshold`
     (default 10) since the last trained build; atomically writes per-package datasets to
     `packages/<pkg>/.natlang/weights/package_train_episodes.jsonl` + `manifest.json`; and
     optionally invokes fast rank-32/48 LoRA training (`--train-adapters`) or emits exact
     memory-ledgered training commands (`--dry-run-train`).
  4. Optionally refreshes the domain's differentiable Hindsight KB overlay
     (`domains/<domain>/.natlang/hkb/hkb_overlay.sqlite`) and `adaptation-priors.json` via
     `evolve_adaptation_pipeline.py` (`--refresh-hkb`).
  5. Runs `node ts-host/dist/cli/main.js evolve consolidate <domain> --prune --json` to graduate
     proven lessons and prune harmful Layer-1 KB entries.
  6. Writes and prints a structured JSON sleep-pass report (`packages_ready_for_lora`,
     `hkb_entries`, `kb_compacted`, `clusters`).
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import gc
import glob
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from typing import Any, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / 'training' / 'neuralese'),
    str(REPO_ROOT / 'scripts' / 'neuralese_data'),
    str(REPO_ROOT / 'scripts'),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402

ADAPTER_ARTIFACT_FILENAMES = (
    'adapter.safetensors',
    'adapter_model.safetensors',
    'adapter_model.bin',
    'lora_factors.pt',
    'checkpoint.pt',
    'soft_prompt.pt',
    'weights.safetensors',
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f'.{path.name}.{os.getpid()}.tmp')
    tmp.write_text(text, encoding='utf-8')
    os.replace(tmp, path)


def _atomic_write_json(path: Path, payload: Any) -> None:
    _atomic_write_text(path, json.dumps(payload, indent=2, ensure_ascii=False) + '\n')


def _iter_jsonl(path: Path):
    if not path.is_file():
        return
    with path.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)


def _load_extra_exclusions(paths: Sequence[Path]) -> tuple[set[str], list[str]]:
    out: set[str] = set()
    sources: list[str] = []
    seen: set[Path] = set()
    for p in paths:
        rp = Path(p).resolve()
        if rp in seen or not rp.is_file():
            continue
        seen.add(rp)
        raw = rp.read_text(encoding='utf-8').strip()
        if not raw:
            continue
        if raw.startswith(('{', '[')):
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                out |= {str(x) for x in parsed if x}
            elif isinstance(parsed, dict):
                vals = (
                    parsed.get('excludedIds')
                    or parsed.get('exclusions')
                    or parsed.get('excluded_ids')
                    or []
                )
                out |= {str(x) for x in vals if x}
        else:
            out |= {
                line.strip()
                for line in raw.splitlines()
                if line.strip() and not line.strip().startswith('#')
            }
        sources.append(str(rp))
    return out, sources


def _is_excluded_record(rec: Mapping[str, Any], excluded: set[str]) -> bool:
    split = rec.get('split')
    norm_split = str(split).strip().lower() if split is not None else ''
    if norm_split != 'train':
        return True
    for key in ('task_id', 'taskId', 'id', 'source_group', 'sourceGroup', 'task_family', 'taskFamily'):
        val = rec.get(key)
        if val and str(val) in excluded:
            return True
    for key in ('task_ids', 'taskIds', 'source_groups', 'sourceGroups'):
        vals = rec.get(key) or ()
        if any(str(v) in excluded for v in vals if v):
            return True
    return False


def _resolve_domain_root(domain_arg: str) -> Path:
    candidate = Path(domain_arg)
    if candidate.is_dir():
        return candidate.resolve()
    under_domains = REPO_ROOT / 'domains' / domain_arg
    if under_domains.is_dir():
        return under_domains.resolve()
    raise FileNotFoundError(f'Domain directory not found: {domain_arg}')


def _discover_run_dirs(run_dirs: Sequence[Path], runs_globs: Sequence[str]) -> list[Path]:
    discovered: list[Path] = []
    seen: set[Path] = set()
    for d in run_dirs:
        p = Path(d).resolve()
        if not p.is_dir():
            raise FileNotFoundError(f'Run directory not found: {d}')
        if p not in seen:
            seen.add(p)
            discovered.append(p)
    for pattern in runs_globs:
        for match in sorted(glob.glob(pattern, recursive=True)):
            p = Path(match).resolve()
            if p.is_dir() and p not in seen:
                seen.add(p)
                discovered.append(p)
    return discovered


def _discover_domain_packages(domain_root: Path) -> list[str]:
    pkgs_dir = domain_root / 'packages'
    if not pkgs_dir.is_dir():
        return []
    return sorted(
        p.name
        for p in pkgs_dir.iterdir()
        if p.is_dir() and not p.name.startswith('.')
    )


def _normalize_mounted_packages(raw: Any) -> list[str]:
    if not isinstance(raw, (list, tuple)):
        return []
    out: list[str] = []
    for item in raw:
        name = str(item or '').strip()
        if name.startswith('pkg:'):
            name = name[4:].strip()
        if name and name not in out:
            out.append(name)
    return out


_SLIM_TURN_KEYS = (
    'turn_index',
    'invocation_id',
    'invocation_role',
    'phase',
    'messages',
    'tools',
    'target',
    'completion',
    'response',
    'output',
    'truncated',
    'verified',
)


def _slim_turns(turns: Sequence[Any]) -> list[dict[str, Any]]:
    """Strip bloated sampling logprobs & redundant token IDs (~10x smaller on disk and in RAM)."""
    out: list[dict[str, Any]] = []
    for t in turns:
        if not isinstance(t, Mapping):
            continue
        slim: dict[str, Any] = {}
        for k in _SLIM_TURN_KEYS:
            if k in t and t[k] is not None:
                slim[k] = t[k]
        # Keep `prompt` only when `messages` is absent (avoid storing 2x full conversation text).
        if 'messages' not in slim and t.get('prompt') is not None:
            slim['prompt'] = t['prompt']
        if slim:
            out.append(slim)
    return out


def _normalize_raw_executor_row(row: Mapping[str, Any], run_dir: Path) -> dict[str, Any] | None:
    if not bool(row.get('passed')) or bool(row.get('criticalFailure') or row.get('critical_failure')):
        return None
    turns = row.get('turns')
    if not isinstance(turns, list) or not turns:
        turns = row.get('trajectory')
    if not isinstance(turns, list) or not turns:
        return None
    slimmed = _slim_turns(turns)
    if not slimmed:
        return None
    ep_id = str(row.get('episode_id') or row.get('attemptId') or '')
    task_id = str(row.get('task_id') or row.get('taskId') or '')
    if not (ep_id and task_id):
        return None
    source_group = str(row.get('source_group') or row.get('sourceGroup') or task_id)
    mounted = _normalize_mounted_packages(row.get('mounted_packages') or row.get('mountedPackages'))
    caps = [str(c) for c in (row.get('exercised_capabilities') or row.get('exercisedCapabilities') or ()) if c]
    return {
        'schema': 'natlang.rollout/1',
        'source_schema': str(row.get('source_schema') or row.get('schema') or 'natlang.train.executor/v1'),
        'episode_kind': 'verified_pass',
        'episode_id': ep_id,
        'task_id': task_id,
        'source_group': source_group,
        'domain': row.get('domain'),
        'split': 'train',
        'passed': True,
        'episode_val_score': float(row.get('episode_val_score', row.get('reward', 1.0)) or 1.0),
        'mounted_packages': mounted,
        'exercised_capabilities': caps,
        'turns': slimmed,
        'run_dir': str(run_dir),
    }


def _normalize_opsd_repair_row(
    row: Mapping[str, Any],
    run_dir: Path,
    pkg_lookup_by_attempt: Mapping[str, list[str]],
    pkg_lookup_by_task: Mapping[str, list[str]],
) -> dict[str, Any] | None:
    if not bool(row.get('answers_withheld', False)):
        return None
    task_id = str(row.get('task_id') or '')
    if not task_id:
        return None
    source_group = str(row.get('source_group') or task_id)

    # Format A: `opsd_repair_segments.jsonl` (`natlang.rollout/1` with `source_schema == natlang.opsd-repair/1`)
    if row.get('schema') == 'natlang.rollout/1' and isinstance(row.get('turns'), list):
        if not bool(row.get('passed')):
            return None
        turns = list(row.get('turns') or ())
        if not turns:
            return None
        ep_id = str(row.get('episode_id') or f'opsd-repair:{task_id}')
        retry_id = ep_id[len('opsd-repair:'):] if ep_id.startswith('opsd-repair:') else ep_id
        mounted = _normalize_mounted_packages(
            row.get('mounted_packages')
            or row.get('mountedPackages')
            or (row.get('provenance') or {}).get('mountedPackages')
            or pkg_lookup_by_attempt.get(retry_id)
            or pkg_lookup_by_task.get(task_id)
        )
        return {
            'schema': 'natlang.rollout/1',
            'source_schema': 'natlang.opsd-repair/1',
            'episode_kind': 'opsd_repair',
            'episode_id': ep_id,
            'task_id': task_id,
            'source_group': source_group,
            'domain': row.get('domain'),
            'split': 'train',
            'passed': True,
            'answers_withheld': True,
            'episode_val_score': float(row.get('episode_val_score', 1.0) or 1.0),
            'mounted_packages': mounted,
            'exercised_capabilities': list(row.get('exercised_capabilities') or ()),
            'turns': _slim_turns(turns),
            'run_dir': str(run_dir),
        }

    # Format B: `opsd_twins.jsonl` (`natlang.opsd-evolve-twin/1`) — ONLY verified passing retry turns!
    retry_id = str(row.get('verified_retry_attempt_id') or '')
    raw_retry_turns = row.get('verified_retry_turns') or []
    if not retry_id or not isinstance(raw_retry_turns, list):
        return None
    verified_turns = [t for t in raw_retry_turns if isinstance(t, Mapping) and bool(t.get('verified', False))]
    if not verified_turns:
        return None
    failed_id = str(row.get('failed_attempt_id') or '')
    mounted = _normalize_mounted_packages(
        row.get('mounted_packages')
        or row.get('mountedPackages')
        or (row.get('provenance') or {}).get('mountedPackages')
        or pkg_lookup_by_attempt.get(retry_id)
        or pkg_lookup_by_attempt.get(failed_id)
        or pkg_lookup_by_task.get(task_id)
    )
    return {
        'schema': 'natlang.rollout/1',
        'source_schema': 'natlang.opsd-repair/1',
        'episode_kind': 'opsd_repair',
        'episode_id': f'opsd-repair:{retry_id}',
        'task_id': task_id,
        'source_group': source_group,
        'domain': row.get('domain'),
        'split': 'train',
        'passed': True,
        'answers_withheld': True,
        'episode_val_score': 1.0,
        'mounted_packages': mounted,
        'exercised_capabilities': [],
        'diagnostic_facts': list(row.get('diagnostic_facts') or ()),
        'turns': _slim_turns(verified_turns),
        'run_dir': str(run_dir),
    }


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as fh:
        while True:
            chunk = fh.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _tokenize_package_jsonl_to_chains(
    *,
    dataset_path: Path,
    chains_out: Path,
    base_model: str,
    max_len: int = 24576,
) -> dict[str, int]:
    """Tokenize `package_train_episodes.jsonl` into a real `exp0_sft.py --chains` pickle bundle."""
    import pickle
    from transformers import AutoTokenizer  # type: ignore

    from scripts.neuralese_data.build_evolve_lfm3_sft_chains import _episode_rows_from_rollout
    from scripts.neuralese_data.exp0_sft import chains_of as build_chains

    tok = AutoTokenizer.from_pretrained(base_model, trust_remote_code=True)
    vocab_size = max(int(getattr(tok, 'vocab_size', 0) or 0), len(tok))
    ep_rows: list[list[dict[str, Any]]] = []
    for rec in _iter_jsonl(dataset_path):
        rows = _episode_rows_from_rollout(rec, tok, vocab_size, allow_exact_ids=True, max_seq_len=max_len)
        if rows:
            ep_rows.append(rows)
    chains = build_chains(ep_rows, max_len=max_len) if ep_rows else []
    chains_out.parent.mkdir(parents=True, exist_ok=True)
    tmp_out = chains_out.with_suffix('.pkl.tmp')
    with tmp_out.open('wb') as fh:
        pickle.dump({'chains': chains, 'vocab_size': vocab_size, 'source': str(dataset_path)}, fh)
    os.replace(tmp_out, chains_out)
    return {'episodes_tokenized': len(ep_rows), 'chains': len(chains)}


def _collect_verified_episodes_by_package(
    *,
    run_dirs: Sequence[Path],
    valid_packages: set[str],
    excluded: set[str],
    spool_dir: Path | None = None,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, int], int]:
    """Stream-scan run directories and group holdout-cleared verified episodes by mounted package.

    When `spool_dir` is provided, full episode JSONL lines are written directly to disk per package
    and only compact metadata dicts are held in RAM (preventing multi-GB OOM across 80+ batches).
    """
    by_pkg: dict[str, list[dict[str, Any]]] = {pkg: [] for pkg in sorted(valid_packages)}
    seen_per_pkg: dict[str, set[tuple[str, str]]] = {pkg: set() for pkg in valid_packages}
    unmatched_counts: Counter[str] = Counter()
    dropped_excluded = 0

    spool_handles: dict[str, Any] = {}
    if spool_dir is not None:
        spool_dir.mkdir(parents=True, exist_ok=True)

    def _record_episode(pkg: str, ep: dict[str, Any]) -> None:
        full_ep = {**ep, 'package_id': pkg}
        if spool_dir is not None:
            fh = spool_handles.get(pkg)
            if fh is None:
                fh = (spool_dir / f'{pkg}.jsonl').open('w', encoding='utf-8')
                spool_handles[pkg] = fh
            fh.write(json.dumps(full_ep, ensure_ascii=False) + '\n')
            by_pkg[pkg].append(
                {
                    'episode_kind': ep['episode_kind'],
                    'episode_id': ep['episode_id'],
                    'task_id': ep['task_id'],
                    'source_group': ep['source_group'],
                    'package_id': pkg,
                    'exercised_capabilities': list(ep.get('exercised_capabilities') or ()),
                }
            )
        else:
            by_pkg[pkg].append(full_ep)

    try:
        for rdir in run_dirs:
            pkg_by_attempt: dict[str, list[str]] = {}
            pkg_by_task: dict[str, list[str]] = {}

            opsd_candidates = [
                rdir / 'adaptation' / 'opsd_repair_segments.jsonl',
                rdir / 'opsd_repair_segments.jsonl',
                rdir / 'converted' / 'opsd_twins.jsonl',
                rdir / 'opsd_twins.jsonl',
                rdir / 'evolve-opsd-twins.jsonl',
            ]
            opsd_path = next((p for p in opsd_candidates if p.is_file()), None)

            exec_candidates = [
                rdir / 'converted' / 'executor_rollouts.jsonl',
                rdir / 'executor_rollouts.jsonl',
                rdir / 'executor_trajectories.jsonl',
            ]
            exec_path = next((p for p in exec_candidates if p.is_file()), None)
            if exec_path is not None:
                with exec_path.open('r', encoding='utf-8', newline='\n') as fh:
                    for raw_line in fh:
                        line = raw_line.strip()
                        if not line:
                            continue
                        # Fast-skip failed episodes when no OPSD file needs attempt->package backfill
                        if opsd_path is None and '"passed": true' not in line and '"passed":true' not in line:
                            continue
                        row = json.loads(line)
                        if not _is_excluded_record(row, excluded):
                            m_pkgs = _normalize_mounted_packages(row.get('mounted_packages') or row.get('mountedPackages'))
                            if m_pkgs and opsd_path is not None:
                                aid = str(row.get('episode_id') or row.get('attemptId') or '')
                                tid = str(row.get('task_id') or row.get('taskId') or '')
                                if aid:
                                    pkg_by_attempt[aid] = m_pkgs
                                if tid and tid not in pkg_by_task:
                                    pkg_by_task[tid] = m_pkgs
                        else:
                            dropped_excluded += 1
                            del row
                            continue

                        norm = _normalize_raw_executor_row(row, rdir)
                        del row
                        if norm is None:
                            continue
                        for pkg in norm['mounted_packages']:
                            if pkg not in valid_packages:
                                unmatched_counts[pkg] += 1
                                continue
                            dedup_key = (norm['episode_kind'], norm['episode_id'])
                            if dedup_key in seen_per_pkg[pkg]:
                                continue
                            seen_per_pkg[pkg].add(dedup_key)
                            _record_episode(pkg, norm)

            if opsd_path is not None:
                for row in _iter_jsonl(opsd_path):
                    if _is_excluded_record(row, excluded):
                        dropped_excluded += 1
                        continue
                    norm = _normalize_opsd_repair_row(row, rdir, pkg_by_attempt, pkg_by_task)
                    if norm is None:
                        continue
                    for pkg in norm['mounted_packages']:
                        if pkg not in valid_packages:
                            unmatched_counts[pkg] += 1
                            continue
                        dedup_key = (norm['episode_kind'], norm['episode_id'])
                        if dedup_key in seen_per_pkg[pkg]:
                            continue
                        seen_per_pkg[pkg].add(dedup_key)
                        _record_episode(pkg, norm)
            pkg_by_attempt.clear()
            pkg_by_task.clear()
            gc.collect()
    finally:
        for fh in spool_handles.values():
            fh.close()

    for pkg in by_pkg:
        by_pkg[pkg].sort(key=lambda ep: (ep['task_id'], ep['episode_kind'], ep['episode_id']))
    return by_pkg, dict(sorted(unmatched_counts.items())), dropped_excluded


def _has_fresh_weights(weights_dir: Path, manifest: Mapping[str, Any] | None) -> tuple[bool, int]:
    """Return `(has_weights_artifact, trained_episode_count)` for a package weights directory."""
    if not weights_dir.is_dir():
        return False, 0
    adapter_exists = False
    if isinstance(manifest, Mapping):
        explicit = manifest.get('adapter_path')
        if isinstance(explicit, str) and explicit.strip():
            ap = (weights_dir / explicit).resolve() if not Path(explicit).is_absolute() else Path(explicit)
            if ap.exists():
                adapter_exists = True
    if not adapter_exists:
        for fname in ADAPTER_ARTIFACT_FILENAMES:
            if (weights_dir / fname).is_file() or (weights_dir / 'adapter' / fname).is_file():
                adapter_exists = True
                break
    if not adapter_exists:
        return False, 0
    if isinstance(manifest, Mapping):
        trained_count = manifest.get('trained_episode_count')
        if trained_count is None and manifest.get('status') == 'trained':
            trained_count = manifest.get('episode_count')
        if isinstance(trained_count, (int, float)) and trained_count >= 0:
            return True, int(trained_count)
    return True, 0


def _build_ledgered_lora_train_command(
    *,
    pkg: str,
    dataset_path: Path,
    weights_dir: Path,
    dataset_sha256: str,
    lora_rank: int,
    budget_gb: float,
    python_bin: str,
    base_model: str | None,
    checkpoint: str | None,
) -> list[str]:
    unit_suffix = dataset_sha256[:8]
    safe_pkg = ''.join(ch if (ch.isalnum() or ch == '-') else '-' for ch in pkg.lower()).strip('-') or 'pkg'
    unit_name = f'sleep-lora-{safe_pkg}-{unit_suffix}'
    adapter_out = weights_dir / 'adapter'
    chains_path = weights_dir / 'chains_train.pkl'
    cmd: list[str] = [
        python_bin,
        str(REPO_ROOT / 'scripts' / 'memory_ledger.py'),
        'run',
        '--no-resumable',
        '--priority',
        'high',
        '--unit',
        unit_name,
        '--budget-gb',
        str(budget_gb),
        '--wait-exit',
        '--env',
        'NATLANG_ALLOW_UNREGISTERED_DATA=1',
        '--',
        python_bin,
        str(REPO_ROOT / 'scripts' / 'neuralese_data' / 'exp0_sft.py'),
        'train',
        '--chains',
        str(chains_path),
        '--open-goal-mix-check',
        'off',
        '--lora-rank',
        str(lora_rank),
        '--lora-alpha',
        str(lora_rank),
        '--out-dir',
        str(adapter_out),
        '--export-factors-dir',
        str(weights_dir),
        '--factors-only',
        '--epochs',
        '2',
    ]
    if base_model:
        cmd.extend(['--base', str(base_model)])
    else:
        cmd.extend(['--base', '<BASE_MODEL_PATH>'])
    if checkpoint:
        cmd.extend(['--checkpoint', str(checkpoint)])
    else:
        cmd.extend(['--checkpoint', '<CHECKPOINT_PATH>'])
    return cmd


def _count_domain_kb_by_scope(domain_root: Path) -> Counter[str]:
    counts: Counter[str] = Counter()
    store_path = domain_root / '.natlang' / 'kb' / 'store.json'
    if not store_path.is_file():
        return counts
    try:
        raw = json.loads(store_path.read_text(encoding='utf-8'))
        for e in raw.get('entries') or ():
            scope = str(e.get('scope') or '')
            if scope:
                counts[scope] += 1
    except Exception:
        pass
    return counts


def _run_layer1_consolidate(
    *,
    domain_root: Path,
    node_bin: str,
    exclusions_file: Path | None,
) -> dict[str, Any]:
    cli_main = REPO_ROOT / 'ts-host' / 'dist' / 'cli' / 'main.js'
    if not cli_main.is_file():
        raise FileNotFoundError(
            f'Built ts-host CLI not found at {cli_main}; run `npm run build` inside ts-host first.'
        )
    cmd = [node_bin, str(cli_main), 'evolve', 'consolidate', str(domain_root), '--prune', '--json']
    if exclusions_file is not None and exclusions_file.is_file():
        cmd.extend(['--exclusions', str(exclusions_file)])
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(
            f'Layer-1 KB consolidation failed (exit {proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}'
        )
    raw_out = proc.stdout.strip()
    if not raw_out:
        raise RuntimeError('Layer-1 KB consolidation returned empty output.')
    parsed = json.loads(raw_out)
    return {
        'ran': True,
        'ok': True,
        'command': cmd,
        'report': parsed,
    }


def run_sleep_compile(
    *,
    domain_root: Path,
    run_dirs: Sequence[Path],
    manifest_paths: Sequence[str] = (),
    exclusion_paths: Sequence[Path] = (),
    min_package_episodes: int = 10,
    growth_threshold: int = 10,
    lora_rank: int = 32,
    train_adapters: bool = False,
    dry_run_train: bool = False,
    refresh_hkb: bool = False,
    run_consolidate: bool = True,
    base_model: str | None = None,
    checkpoint: str | None = None,
    train_budget_gb: float = 48.0,
    node_bin: str | None = None,
    python_bin: str | None = None,
    report_out: Path | None = None,
) -> dict[str, Any]:
    domain_root = Path(domain_root).resolve()
    if not domain_root.is_dir():
        raise FileNotFoundError(f'Domain directory not found: {domain_root}')
    if min_package_episodes < 1:
        raise ValueError('--min-package-episodes must be >= 1')
    if growth_threshold < 1:
        raise ValueError('--growth-threshold must be >= 1')
    if lora_rank < 1:
        raise ValueError('--lora-rank must be >= 1')

    domain_name = domain_root.name
    py_exe = python_bin or sys.executable
    node_exe = node_bin or shutil.which('node') or 'node'

    # 1. Fail-closed held-out exclusion set (`held-v2/v3/v4` manifests + reservations + domain/extra exclusions.json)
    excluded, excl_sources = load_held_exclusions(list(manifest_paths) if manifest_paths else None)
    for m_src in list(excl_sources):
        mp = Path(m_src)
        if mp.name == 'manifest.json' and mp.is_file():
            try:
                m_data = json.loads(mp.read_text(encoding='utf-8'))
                if isinstance(m_data, Mapping):
                    for grp in m_data.get('excluded_split_groups') or ():
                        if grp:
                            excluded.add(str(grp))
                    for t in m_data.get('tasks') or ():
                        if isinstance(t, Mapping) and t.get('id'):
                            excluded.add(str(t['id']))
            except Exception:
                pass
    all_excl_paths: list[Path] = list(exclusion_paths)
    domain_excl = domain_root / '.natlang' / 'exclusions.json'
    if domain_excl.is_file():
        all_excl_paths.append(domain_excl)
    for rdir in run_dirs:
        run_excl = Path(rdir) / 'exclusions.json'
        if run_excl.is_file():
            all_excl_paths.append(run_excl)
    extra_excluded, extra_sources = _load_extra_exclusions(all_excl_paths)
    excluded |= extra_excluded
    excl_sources.extend(extra_sources)

    # 2. Discover domain packages and stream-group verified episodes + OPSD repairs (constant low RAM)
    valid_packages = _discover_domain_packages(domain_root)
    valid_pkg_set = set(valid_packages)
    spool_dir = Path(tempfile.mkdtemp(prefix='natlang-sleep-spool-'))
    try:
        by_pkg, unmatched_packages, dropped_excluded = _collect_verified_episodes_by_package(
            run_dirs=run_dirs,
            valid_packages=valid_pkg_set,
            excluded=excluded,
            spool_dir=spool_dir,
        )

        # 3. Identify packages ready for LoRA / soft-prompt weight build & write datasets + manifests
        packages_ready_for_lora: list[dict[str, Any]] = []
        package_summaries: dict[str, dict[str, Any]] = {}

        for pkg in valid_packages:
            episodes = by_pkg.get(pkg, [])
            verified_count = len(episodes)
            pass_count = sum(1 for e in episodes if e['episode_kind'] == 'verified_pass')
            repair_count = sum(1 for e in episodes if e['episode_kind'] == 'opsd_repair')
            pkg_dir = domain_root / 'packages' / pkg
            weights_dir = pkg_dir / '.natlang' / 'weights'
            manifest_path = weights_dir / 'manifest.json'
            prev_manifest: dict[str, Any] | None = None
            if manifest_path.is_file():
                try:
                    prev_manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
                except Exception:
                    prev_manifest = None

            has_weights, prev_trained_count = _has_fresh_weights(weights_dir, prev_manifest)
            episode_growth = verified_count - prev_trained_count
            needs_build = verified_count >= min_package_episodes and (
                (not has_weights) or (episode_growth >= growth_threshold)
            )
            reason = (
                'missing_weights'
                if (needs_build and not has_weights)
                else ('episode_growth' if needs_build else ('insufficient_episodes' if verified_count < min_package_episodes else 'weights_fresh'))
            )

            pkg_summary: dict[str, Any] = {
                'package_id': pkg,
                'verified_episodes': verified_count,
                'verified_pass_episodes': pass_count,
                'opsd_repair_episodes': repair_count,
                'has_fresh_weights': has_weights and not needs_build,
                'previous_trained_episode_count': prev_trained_count,
                'episode_growth': episode_growth,
                'ready_for_lora': needs_build,
                'reason': reason,
            }

            if needs_build:
                dataset_path = weights_dir / 'package_train_episodes.jsonl'
                weights_dir.mkdir(parents=True, exist_ok=True)
                spooled = spool_dir / f'{pkg}.jsonl'
                tmp_dst = weights_dir / '.package_train_episodes.jsonl.tmp'
                if spooled.is_file():
                    shutil.copyfile(spooled, tmp_dst)
                    os.replace(tmp_dst, dataset_path)
                else:
                    _atomic_write_text(dataset_path, '')
                dataset_sha256 = _sha256_file(dataset_path)

                train_cmd = _build_ledgered_lora_train_command(
                    pkg=pkg,
                    dataset_path=dataset_path,
                    weights_dir=weights_dir,
                    dataset_sha256=dataset_sha256,
                    lora_rank=lora_rank,
                    budget_gb=train_budget_gb,
                    python_bin=py_exe,
                    base_model=base_model,
                    checkpoint=checkpoint,
                )

                status = 'dry_run' if dry_run_train else 'dataset_ready'
                trained_count_out = prev_trained_count
                train_exit_code: int | None = None

                if train_adapters and not dry_run_train:
                    if not base_model or not checkpoint:
                        raise ValueError(
                            '--train-adapters requires both --base-model and --checkpoint (or pass --dry-run-train).'
                        )
                    chains_path = weights_dir / 'chains_train.pkl'
                    if Path(base_model).exists():
                        _tokenize_package_jsonl_to_chains(
                            dataset_path=dataset_path,
                            chains_out=chains_path,
                            base_model=str(base_model),
                        )
                    proc = subprocess.run(train_cmd, capture_output=True, text=True, check=False)
                    train_exit_code = proc.returncode
                    if proc.returncode != 0:
                        status = 'train_failed'
                        manifest_payload = {
                            'schema': 'natlang.package-weights-manifest/1',
                            'package_id': pkg,
                            'domain': domain_name,
                            'updated_at': _utc_now_iso(),
                            'episode_count': verified_count,
                            'verified_pass_count': pass_count,
                            'opsd_repair_count': repair_count,
                            'previous_trained_episode_count': prev_trained_count,
                            'trained_episode_count': prev_trained_count,
                            'episode_growth': episode_growth,
                            'lora_rank': lora_rank,
                            'dataset_path': dataset_path.name,
                            'dataset_sha256': dataset_sha256,
                            'reason': reason,
                            'status': status,
                            'train_exit_code': train_exit_code,
                            'train_command': train_cmd,
                            'task_ids': sorted({ep['task_id'] for ep in episodes}),
                            'source_groups': sorted({ep['source_group'] for ep in episodes}),
                        }
                        _atomic_write_json(manifest_path, manifest_payload)
                        raise RuntimeError(
                            f'Adapter training failed for package {pkg} (exit {proc.returncode}): '
                            f'{proc.stderr.strip() or proc.stdout.strip()}'
                        )
                    status = 'trained'
                    trained_count_out = verified_count

                manifest_payload = {
                    'schema': 'natlang.package-weights-manifest/1',
                    'package_id': pkg,
                    'domain': domain_name,
                    'updated_at': _utc_now_iso(),
                    'episode_count': verified_count,
                    'verified_pass_count': pass_count,
                    'opsd_repair_count': repair_count,
                    'previous_trained_episode_count': prev_trained_count,
                    'trained_episode_count': trained_count_out,
                    'episode_growth': episode_growth,
                    'lora_rank': lora_rank,
                    'dataset_path': dataset_path.name,
                    'dataset_sha256': dataset_sha256,
                    'reason': reason,
                    'status': status,
                    'train_command': train_cmd,
                    'task_ids': sorted({ep['task_id'] for ep in episodes}),
                    'source_groups': sorted({ep['source_group'] for ep in episodes}),
                }
                if train_exit_code is not None:
                    manifest_payload['train_exit_code'] = train_exit_code
                _atomic_write_json(manifest_path, manifest_payload)

                ready_entry = {
                    'package_id': pkg,
                    'verified_episodes': verified_count,
                    'verified_pass_episodes': pass_count,
                    'opsd_repair_episodes': repair_count,
                    'episode_growth': episode_growth,
                    'reason': reason,
                    'lora_rank': lora_rank,
                    'dataset_path': str(dataset_path),
                    'manifest_path': str(manifest_path),
                    'dataset_sha256': dataset_sha256,
                    'status': status,
                    'train_command': train_cmd,
                }
                packages_ready_for_lora.append(ready_entry)
                pkg_summary.update({
                    'dataset_path': str(dataset_path),
                    'manifest_path': str(manifest_path),
                    'status': status,
                })

            package_summaries[pkg] = pkg_summary
    finally:
        shutil.rmtree(spool_dir, ignore_errors=True)

    # 4. Optional Hindsight KB overlay (`domains/<domain>/.natlang/hkb/hkb_overlay.sqlite`) + adaptation-priors.json
    hkb_entries = 0
    hkb_overlay_path = domain_root / '.natlang' / 'hkb' / 'hkb_overlay.sqlite'
    adaptation_priors_path = domain_root / '.natlang' / 'adaptation-priors.json'
    hkb_summary: dict[str, Any] | None = None
    if refresh_hkb:
        from evolve_adaptation_pipeline import build_evolve_adaptation_artifacts

        hkb_dir = domain_root / '.natlang' / 'hkb'
        hkb_run_dirs = [*run_dirs]
        if domain_root not in hkb_run_dirs:
            hkb_run_dirs.append(domain_root)
        hkb_summary = build_evolve_adaptation_artifacts(
            run_dirs=hkb_run_dirs,
            out_dir=hkb_dir,
            manifest_paths=manifest_paths,
            exclusion_paths=all_excl_paths,
            sync_priors_to=[domain_root],
        )
        hkb_entries = int(hkb_summary['counts']['hkb_overlay_entries'])

    # 5. Layer-1 KB consolidation (`node ts-host/dist/cli/main.js evolve consolidate <domain> --prune --json`)
    if run_consolidate:
        kb_compacted = _run_layer1_consolidate(
            domain_root=domain_root,
            node_bin=node_exe,
            exclusions_file=domain_excl if domain_excl.is_file() else None,
        )
    else:
        kb_compacted = {'ran': False, 'ok': True, 'skipped': True}

    # 6. Build structured package/topic clusters summary after consolidation
    kb_scope_counts = _count_domain_kb_by_scope(domain_root)
    clusters: list[dict[str, Any]] = []
    for pkg in valid_packages:
        episodes = by_pkg.get(pkg, [])
        cap_counts: Counter[str] = Counter()
        for ep in episodes:
            for c in ep.get('exercised_capabilities') or ():
                cap_counts[str(c)] += 1
        scope = f'pkg:{pkg}'
        clusters.append({
            'cluster_id': scope,
            'scope': scope,
            'package_id': pkg,
            'verified_episodes': len(episodes),
            'verified_pass_episodes': package_summaries[pkg]['verified_pass_episodes'],
            'opsd_repair_episodes': package_summaries[pkg]['opsd_repair_episodes'],
            'unique_tasks': len({ep['task_id'] for ep in episodes}),
            'unique_source_groups': len({ep['source_group'] for ep in episodes}),
            'kb_entry_count': int(kb_scope_counts.get(scope, 0)),
            'ready_for_lora': package_summaries[pkg]['ready_for_lora'],
            'top_capabilities': [k for k, _ in cap_counts.most_common(5)],
        })

    # Include domain-level KB cluster if present
    domain_scope = f'domain:{domain_name}'
    if kb_scope_counts.get(domain_scope, 0) > 0:
        clusters.append({
            'cluster_id': domain_scope,
            'scope': domain_scope,
            'package_id': None,
            'verified_episodes': 0,
            'verified_pass_episodes': 0,
            'opsd_repair_episodes': 0,
            'unique_tasks': 0,
            'unique_source_groups': 0,
            'kb_entry_count': int(kb_scope_counts[domain_scope]),
            'ready_for_lora': False,
            'top_capabilities': [],
        })

    report = {
        'schema': 'natlang.sleep-compiler-report/1',
        'timestamp': _utc_now_iso(),
        'domain': domain_name,
        'domain_root': str(domain_root),
        'run_dirs_scanned': [str(d) for d in run_dirs],
        'exclusion_sources': excl_sources,
        'exclusion_count': len(excluded),
        'dropped_excluded': dropped_excluded,
        'min_package_episodes': min_package_episodes,
        'growth_threshold': growth_threshold,
        'lora_rank': lora_rank,
        'packages_ready_for_lora': packages_ready_for_lora,
        'package_summaries': package_summaries,
        'unmatched_packages': unmatched_packages,
        'hkb_refreshed': bool(refresh_hkb),
        'hkb_entries': hkb_entries,
        'hkb_overlay_path': str(hkb_overlay_path) if hkb_overlay_path.is_file() else None,
        'adaptation_priors_path': str(adaptation_priors_path) if adaptation_priors_path.is_file() else None,
        'kb_compacted': kb_compacted,
        'clusters': clusters,
    }
    if hkb_summary is not None:
        report['hkb_pipeline_counts'] = hkb_summary['counts']

    out_path = Path(report_out).resolve() if report_out is not None else (domain_root / '.natlang' / 'sleep_compiler_report.json')
    _atomic_write_json(out_path, report)
    report['report_path'] = str(out_path)
    return report


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='Autonomous background Sleep Compiler for Disk-Backed MoE package LoRAs, HKB overlay, and Layer-1 KB consolidation.'
    )
    parser.add_argument('domain_pos', nargs='?', default=None, help='Living domain directory or name under domains/<domain>')
    parser.add_argument('--domain', dest='domain_flag', default=None, help='Living domain directory or name under domains/<domain>')
    parser.add_argument('--run-dir', action='append', type=Path, default=[], help='Completed evolve run directory (repeatable)')
    parser.add_argument('--runs-glob', action='append', default=[], help='Glob pattern matching completed evolve run directories (repeatable)')
    parser.add_argument('--manifest', action='append', default=[], help='Explicit held-out manifest.json path(s)')
    parser.add_argument('--exclusions', action='append', type=Path, default=[], help='Additional exclusions.json path(s)')
    parser.add_argument('--min-package-episodes', type=int, default=10, help='Minimum verified episodes per package to prepare LoRA training (default 10)')
    parser.add_argument('--growth-threshold', type=int, default=10, help='Minimum new verified episodes since last weight build to trigger rebuild (default 10)')
    parser.add_argument('--lora-rank', type=int, default=32, help='LoRA rank for fast per-package adapters (e.g., 32 or 48; default 32)')
    parser.add_argument('--train-adapters', action='store_true', help='Invoke memory-ledgered LoRA adapter training for ready packages')
    parser.add_argument('--dry-run-train', action='store_true', help='Emit exact ledgered LoRA training commands without executing training')
    parser.add_argument('--base-model', default=None, help='Base model path passed to exp0_sft.py --base')
    parser.add_argument('--checkpoint', default=None, help='Starting checkpoint path passed to exp0_sft.py --checkpoint')
    parser.add_argument('--train-budget-gb', type=float, default=48.0, help='Memory ledger budget (GiB) for emitted/invoked LoRA training commands')
    parser.add_argument('--refresh-hkb', action='store_true', help='Refresh domains/<domain>/.natlang/hkb/hkb_overlay.sqlite and adaptation-priors.json')
    parser.add_argument('--skip-consolidate', action='store_true', help='Skip running `node ts-host/dist/cli/main.js evolve consolidate <domain> --prune --json`')
    parser.add_argument('--node-bin', default=None, help='Explicit node binary for evolve consolidate')
    parser.add_argument('--python-bin', default=None, help='Explicit python binary for emitted/invoked training commands')
    parser.add_argument('--report-out', type=Path, default=None, help='Output path for the JSON sleep-pass report')
    args = parser.parse_args(argv)
    if not (args.domain_flag or args.domain_pos):
        parser.error('domain directory is required (pass positional DOMAIN or --domain PATH)')
    return args


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    domain_root = _resolve_domain_root(args.domain_flag or args.domain_pos)
    run_dirs = _discover_run_dirs(args.run_dir, args.runs_glob)
    report = run_sleep_compile(
        domain_root=domain_root,
        run_dirs=run_dirs,
        manifest_paths=args.manifest,
        exclusion_paths=args.exclusions,
        min_package_episodes=args.min_package_episodes,
        growth_threshold=args.growth_threshold,
        lora_rank=args.lora_rank,
        train_adapters=args.train_adapters,
        dry_run_train=args.dry_run_train,
        refresh_hkb=args.refresh_hkb,
        run_consolidate=not args.skip_consolidate,
        base_model=args.base_model,
        checkpoint=args.checkpoint,
        train_budget_gb=args.train_budget_gb,
        node_bin=args.node_bin,
        python_bin=args.python_bin,
        report_out=args.report_out,
    )
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
