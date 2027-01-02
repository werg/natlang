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
     `packages/<pkg>/.natlang/weights/package_train_episodes.jsonl` + `sleep_state.json`; and
     optionally invokes fast rank-32/48 LoRA training (`--train-adapters`) — automatically packaging
     exported LoRA factors into servable `natlang.adapters/v1` `manifest.json` + `result.json`
     (`natlang.tune.build-result/1`) + `artifacts/nnt1_*.nnt` — or emits exact memory-ledgered
     training commands (`--dry-run-train`). Can also package an already-trained factor directory
     standalone via `--package-factors-dir`.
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
import gzip
import json
import math
import uuid
import os
from pathlib import Path
import re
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
from natlang_neuralese.common.hashing import (  # noqa: E402
    sha256_file_hex,
    sha256_file_hex_cached,
    sha256_hex,
)
from natlang_neuralese.common.jsonio import (  # noqa: E402
    canonical_json_bytes,
    write_bytes_durable,
)

WEIGHTS_MANIFEST_SCHEMA = 'natlang.adapters/v1'
TUNE_BUILD_RESULT_SCHEMA = 'natlang.tune.build-result/1'
SLEEP_STATE_SCHEMA = 'natlang.sleep-compiler-state/1'
SLEEP_STATE_FILENAME = 'sleep_state.json'
META_BANK_SCHEMA = 'natlang.domain-meta-bank/1'
META_BANK_PT_FILENAME = 'meta_bank.pt'
META_BANK_MANIFEST_FILENAME = 'meta_bank_manifest.json'
META_BANK_SHARED_BASIS_FILENAME = 'shared_basis_fp32.safetensors'
SHARED_BASIS_CORE_SCHEMA = 'natlang.shared-basis-core/1'
SHARED_BASIS_CORE_FILENAME = 'shared_basis_core.pt'
SHARED_BASIS_CORE_SAFETENSORS_SCHEMA = 'natlang.sglang-shared-basis-core/1'
SHARED_BASIS_CORE_SAFETENSORS_FILENAME = 'shared_basis_core_fp32.safetensors'
TRAINABLE_ROWS_FILENAME = 'trainable_rows_fp32.safetensors'
NATIVE_IDENTITY_KEYS = (
    'architecture',
    'checkpoint_sha256',
    'embedding_weight_sha256',
    'tokenizer_fingerprint',
)
_SHA256_HEX_RE = re.compile(r'^[0-9a-f]{64}$')
FACTOR_EXPORT_FILENAMES = (
    'adapter_factors_fp32.safetensors',
    'lora_factors.pt',
    'adapter_model.safetensors',
    'adapter_model.bin',
)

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


def _open_jsonl_text(path: Path):
    if path.suffix == '.gz':
        return gzip.open(path, 'rt', encoding='utf-8', newline='\n')
    return path.open('r', encoding='utf-8', newline='\n')


def _first_existing_jsonl(candidates: Sequence[Path]) -> Path | None:
    for cand in candidates:
        if cand.is_file():
            return cand
        gz = cand.with_name(cand.name + '.gz')
        if gz.is_file():
            return gz
    return None


def _iter_jsonl(path: Path | None):
    if path is None or not path.is_file():
        return
    with _open_jsonl_text(path) as fh:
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


def discover_all_domains(domains_root: Path | None = None) -> list[Path]:
    """Discover all living NatLang domain directories containing a `packages/` subdirectory."""
    root_dir = Path(domains_root).resolve() if domains_root is not None else (REPO_ROOT / 'domains')
    if not root_dir.is_dir():
        return []
    return sorted(
        p.resolve()
        for p in root_dir.iterdir()
        if p.is_dir() and not p.name.startswith('.') and (p / 'packages').is_dir()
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
    'teacher_topk',
    'on_policy_only',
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
    meta = row.get('metadata') if isinstance(row.get('metadata'), Mapping) else {}
    ep_id = str(row.get('episode_id') or row.get('attemptId') or meta.get('attempt_id') or meta.get('episode_key') or '')
    task_id = str(row.get('task_id') or row.get('taskId') or '')
    if not (ep_id and task_id):
        return None
    src_groups = row.get('source_groups') or row.get('sourceGroups') or ()
    source_group = str(
        row.get('source_group')
        or row.get('sourceGroup')
        or (src_groups[0] if isinstance(src_groups, (list, tuple)) and src_groups else '')
        or meta.get('group_id')
        or task_id
    )
    mounted = _normalize_mounted_packages(
        row.get('mounted_packages')
        or row.get('mountedPackages')
        or meta.get('mounted_packages')
        or meta.get('mountedPackages')
    )
    caps = [str(c) for c in (row.get('exercised_capabilities') or row.get('exercisedCapabilities') or ()) if c]
    return {
        'schema': 'natlang.rollout/1',
        'source_schema': str(row.get('source_schema') or row.get('schema') or 'natlang.train.executor/v1'),
        'episode_kind': 'verified_pass',
        'episode_id': ep_id,
        'task_id': task_id,
        'source_group': source_group,
        'domain': row.get('domain') or meta.get('evolve_domain') or meta.get('domain'),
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


def _json_number(value: int | float) -> int | float:
    f = float(value)
    if not math.isfinite(f):
        raise ValueError(f'non-finite numeric value: {value!r}')
    return int(f) if f.is_integer() else f


def _validate_native_identity(raw: Any) -> dict[str, str]:
    if not isinstance(raw, Mapping):
        raise ValueError('base_native_identity must be a mapping with exact 4 native model identity keys')
    if set(raw.keys()) != set(NATIVE_IDENTITY_KEYS):
        missing = sorted(set(NATIVE_IDENTITY_KEYS) - set(raw.keys()))
        extra = sorted(set(raw.keys()) - set(NATIVE_IDENTITY_KEYS))
        raise ValueError(
            f'base_native_identity must contain exact keys {NATIVE_IDENTITY_KEYS} '
            f'(missing={missing}, extra={extra})'
        )
    arch = raw.get('architecture')
    if not isinstance(arch, str) or not arch.strip():
        raise ValueError('base_native_identity.architecture must be a non-empty string')
    out: dict[str, str] = {'architecture': arch}
    for key in ('checkpoint_sha256', 'embedding_weight_sha256', 'tokenizer_fingerprint'):
        val = raw.get(key)
        if not isinstance(val, str) or not _SHA256_HEX_RE.fullmatch(val):
            raise ValueError(f'base_native_identity.{key} must be a 64-character lowercase SHA-256 hex digest')
        out[key] = val
    return out


def _load_base_identity_from_json(path: Path) -> dict[str, str]:
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    if not isinstance(data, Mapping):
        raise ValueError(f'{path}: expected JSON object containing NativeModelIdentity')
    for candidate in (
        data,
        data.get('base'),
        data.get('base_native_identity'),
        data.get('native_identity'),
        data.get('lineage'),
        (data.get('receipt') or {}).get('base_native_identity') if isinstance(data.get('receipt'), Mapping) else None,
    ):
        if isinstance(candidate, Mapping) and set(candidate.keys()) == set(NATIVE_IDENTITY_KEYS):
            return _validate_native_identity(candidate)
    raise ValueError(f'{path}: no valid 4-field NativeModelIdentity found')


def _resolve_base_native_identity(
    *,
    base_native_identity: Mapping[str, Any] | None = None,
    base_identity_json: Path | None = None,
    policy_manifest: Mapping[str, Any] | None = None,
    checkpoint: str | Path | None = None,
    base_model: str | Path | None = None,
) -> dict[str, str]:
    """Resolve an exact 4-field NativeModelIdentity without ever fabricating hashes."""
    identity: dict[str, str] | None = None
    if base_native_identity is not None:
        identity = _validate_native_identity(base_native_identity)
    elif base_identity_json is not None:
        identity = _load_base_identity_from_json(Path(base_identity_json))
    elif isinstance(policy_manifest, Mapping) and isinstance(policy_manifest.get('base_native_identity'), Mapping):
        identity = _validate_native_identity(policy_manifest['base_native_identity'])
    else:
        ckpt_candidate: Path | None = None
        if checkpoint:
            p = Path(checkpoint)
            if p.is_file():
                ckpt_candidate = p
        if ckpt_candidate is None and isinstance(policy_manifest, Mapping):
            src_ckpt = policy_manifest.get('source_checkpoint_id')
            if isinstance(src_ckpt, str) and src_ckpt.strip():
                p = Path(src_ckpt)
                if p.is_file():
                    ckpt_candidate = p
        if ckpt_candidate is None:
            raise ValueError(
                'Cannot seal natlang.adapters/v1 release without an exact 4-field base NativeModelIdentity '
                '(pass base_native_identity, --base-identity-json, or an existing --checkpoint).'
            )
        from natlang_neuralese.model.native_model import load_native_checkpoint, native_identity as compute_native_identity

        ckpt_sha = sha256_file_hex_cached(ckpt_candidate)
        model, _tok, _roles, config, _state = load_native_checkpoint(
            str(ckpt_candidate),
            base=str(base_model) if base_model else None,
            device='cpu',
            allow_weights_only=True,
        )
        try:
            identity = _validate_native_identity(compute_native_identity(model, config, checkpoint_sha256=ckpt_sha))
        finally:
            del model
            gc.collect()

    expected_ckpt_sha = (
        policy_manifest.get('base_checkpoint_sha256')
        if isinstance(policy_manifest, Mapping)
        else None
    )
    if (
        isinstance(expected_ckpt_sha, str)
        and _SHA256_HEX_RE.fullmatch(expected_ckpt_sha)
        and identity['checkpoint_sha256'] != expected_ckpt_sha
    ):
        raise ValueError(
            f"base_native_identity.checkpoint_sha256 ({identity['checkpoint_sha256']}) != "
            f"policy_manifest.base_checkpoint_sha256 ({expected_ckpt_sha})"
        )
    return identity


_PEFT_LORA_KEY_RE = re.compile(
    r'^(?:base_model\.model\.)?(.+?)\.lora_(A|B)(?:\.[^.]+)?(?:\.weight)?$'
)


def _normalize_adapter_param_name(raw_name: str) -> str:
    name = raw_name.strip()
    if name.startswith('base_model.model.'):
        name = name[len('base_model.model.'):]
    if name.startswith('port.hf.') and '.layers.' in name:
        norm = name
    elif name.startswith('model.layers.'):
        norm = 'port.hf.' + name
    elif name.startswith('layers.'):
        norm = 'port.hf.model.' + name
    else:
        raise ValueError(
            f'Unsupported LoRA parameter name {raw_name!r}; expected model.layers.* or port.hf.model.layers.*'
        )
    if not norm.endswith(('.weight', '.experts.gate_up', '.experts.down')):
        norm = norm + '.weight'
    return norm


def _parse_lora_factor_key(key: str) -> tuple[str, str] | None:
    """Parse native (`lora_A.<param>`) or PEFT (`[base_model.model.]<param>.lora_A[.adapter][.weight]`) factor keys."""
    if key.startswith('lora_A.'):
        return 'A', key[len('lora_A.'):]
    if key.startswith('lora_B.'):
        return 'B', key[len('lora_B.'):]
    m = _PEFT_LORA_KEY_RE.fullmatch(key)
    if m is not None:
        return m.group(2), m.group(1)
    return None


def _lookup_matrix_scale(
    scales: Mapping[str, float],
    raw_name: str,
    norm_name: str,
    default_scale: float,
) -> float:
    candidates = [raw_name, norm_name]
    if norm_name.startswith('port.hf.'):
        candidates.append(norm_name[len('port.hf.'):])
    if norm_name.startswith('port.hf.model.'):
        candidates.append(norm_name[len('port.hf.model.'):])
    for base in list(candidates):
        if base.endswith('.weight'):
            candidates.append(base[:-len('.weight')])
        else:
            candidates.append(base + '.weight')
    for key in candidates:
        if key in scales:
            return float(scales[key])
    return float(default_scale)


def _load_factor_tensors(
    factors_dir: Path,
    policy_manifest: Mapping[str, Any],
) -> tuple[Path, dict[str, Any], dict[str, float]]:
    import torch

    explicit_name = policy_manifest.get('adapter_factors_file')
    candidates: list[Path] = []
    if isinstance(explicit_name, str) and explicit_name.strip():
        candidates.append(factors_dir / explicit_name)
    for fname in FACTOR_EXPORT_FILENAMES:
        p = factors_dir / fname
        if p not in candidates:
            candidates.append(p)
    factors_path = next((p for p in candidates if p.is_file()), None)
    if factors_path is None:
        raise FileNotFoundError(
            f'No LoRA factor artifact found in {factors_dir} '
            f'(checked {[p.name for p in candidates]})'
        )
    expected_sha = policy_manifest.get('adapter_factors_sha256')
    if isinstance(expected_sha, str) and expected_sha.strip():
        actual_sha = sha256_file_hex(factors_path)
        if actual_sha != expected_sha:
            raise ValueError(
                f'Factor checksum mismatch for {factors_path.name}: {actual_sha} != {expected_sha}'
            )

    scales: dict[str, float] = {}
    if isinstance(policy_manifest.get('scales'), Mapping):
        for k, v in policy_manifest['scales'].items():
            scales[str(k)] = float(v)

    tensors: dict[str, torch.Tensor] = {}
    if factors_path.suffix == '.safetensors':
        from safetensors import safe_open

        with safe_open(str(factors_path), framework='pt', device='cpu') as handle:
            for key in handle.keys():
                tensors[key] = handle.get_tensor(key)
    else:
        loaded = torch.load(str(factors_path), map_location='cpu', weights_only=True)
        if not isinstance(loaded, Mapping):
            raise ValueError(f'{factors_path}: expected a mapping of LoRA tensors')
        raw_tensors = loaded.get('tensors') if isinstance(loaded.get('tensors'), Mapping) else loaded
        if isinstance(loaded.get('scales'), Mapping):
            for k, v in loaded['scales'].items():
                scales.setdefault(str(k), float(v))
        for key, val in raw_tensors.items():
            if isinstance(val, torch.Tensor):
                tensors[str(key)] = val
    return factors_path, tensors, scales


def _seal_weights_manifest(manifest_body: Mapping[str, Any]) -> dict[str, Any]:
    """Compute exact `natlang.adapters/v1` digest matching `ts-host/src/adaptation/weights/manifest.ts`."""
    body = {k: v for k, v in manifest_body.items() if k != 'digest'}
    digest = sha256_hex(
        f'{WEIGHTS_MANIFEST_SCHEMA}\0'.encode('utf-8')
        + canonical_json_bytes(body, allow_nan=False)
    )
    return {**body, 'digest': digest}


def _read_json_if_exists(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        parsed = json.loads(path.read_text(encoding='utf-8'))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def export_lora_factors_to_weight_release(
    *,
    factors_dir: Path,
    weights_dir: Path,
    package_id: str,
    domain: str | None = None,
    base_native_identity: Mapping[str, Any] | None = None,
    base_identity_json: Path | None = None,
    base_model: str | Path | None = None,
    checkpoint: str | Path | None = None,
    lora_rank: int | None = None,
    lora_alpha: float | None = None,
    trained_episode_count: int | None = None,
    dataset_sha256: str | None = None,
    extra_sleep_state: Mapping[str, Any] | None = None,
    cleanup_weights_scratch: bool = True,
) -> dict[str, Any]:
    """Bridge `exp0_sft.py --export-factors-dir` outputs into a servable `natlang.adapters/v1` + `.nnt` release.

    Writes:
      - `<weights_dir>/artifacts/<nnt1_id>.nnt` (native `adapter-coefficients` `free-lora` tensor artifact)
      - `<weights_dir>/manifest.json` (sealed `natlang.adapters/v1` manifest accepted by `ts-host` `validateManifest`)
      - `<weights_dir>/result.json` (`natlang.tune.build-result/1` accepted by `loadProgramWeights` & `serve_native_checkpoint.py --adapter-release`)
      - `<weights_dir>/sleep_state.json` (Sleep Compiler bookkeeping, kept separate from `manifest.json`)
    """
    import torch
    from natlang_neuralese.model.native_adapters import SCHEMA as ADAPTER_SCHEMA
    from natlang_neuralese.model.native_artifact import (
        NativeTensorArtifact,
        decode_native_tensor_artifact,
        encode_native_tensor_artifact,
        native_tensor_artifact_id,
    )

    fdir = Path(factors_dir).resolve()
    if not fdir.is_dir():
        raise FileNotFoundError(f'Factors directory not found: {fdir}')
    wdir = Path(weights_dir).resolve()
    wdir.mkdir(parents=True, exist_ok=True)
    pkg = str(package_id or '').strip()
    if not pkg:
        raise ValueError('package_id must be a non-empty string')

    policy_manifest_path = fdir / 'policy_manifest.json'
    policy_manifest: dict[str, Any] = {}
    if policy_manifest_path.is_file():
        loaded_pm = json.loads(policy_manifest_path.read_text(encoding='utf-8'))
        if not isinstance(loaded_pm, dict):
            raise ValueError(f'{policy_manifest_path}: expected JSON object')
        policy_manifest = loaded_pm

    identity = _resolve_base_native_identity(
        base_native_identity=base_native_identity,
        base_identity_json=base_identity_json,
        policy_manifest=policy_manifest,
        checkpoint=checkpoint,
        base_model=base_model,
    )

    factors_path, raw_tensors, scales = _load_factor_tensors(fdir, policy_manifest)

    pair_a: dict[str, tuple[str, torch.Tensor]] = {}
    pair_b: dict[str, tuple[str, torch.Tensor]] = {}
    trainable_rows_tensors: dict[str, torch.Tensor] = {}
    unrecognized_lora_keys: list[str] = []
    for key, tensor in raw_tensors.items():
        if key in ('trainable_rows.rows', 'trainable_rows.token_ids'):
            trainable_rows_tensors[key] = tensor.detach().to(device='cpu').contiguous()
            continue
        parsed_key = _parse_lora_factor_key(key)
        if parsed_key is not None:
            side, raw_name = parsed_key
            norm_name = _normalize_adapter_param_name(raw_name)
            if side == 'A':
                if norm_name in pair_a:
                    raise ValueError(f'Duplicate lora_A factor for {norm_name} (key={key!r})')
                pair_a[norm_name] = (raw_name, tensor)
            else:
                if norm_name in pair_b:
                    raise ValueError(f'Duplicate lora_B factor for {norm_name} (key={key!r})')
                pair_b[norm_name] = (raw_name, tensor)
        elif 'lora_' in key.lower():
            unrecognized_lora_keys.append(key)

    if unrecognized_lora_keys:
        raise ValueError(
            f'Refusing to silently drop unrecognized LoRA factor keys in {factors_path}: {sorted(unrecognized_lora_keys)[:5]}'
        )
    if set(pair_a.keys()) != set(pair_b.keys()):
        only_a = sorted(set(pair_a) - set(pair_b))
        only_b = sorted(set(pair_b) - set(pair_a))
        raise ValueError(f'Unmatched LoRA factor pairs in {factors_path}: only_A={only_a[:5]}, only_B={only_b[:5]}')
    if not pair_a:
        raise ValueError(f'No lora_A.*/lora_B.* factor pairs found in {factors_path}')

    param_names = sorted(pair_a.keys())
    inferred_ranks: list[int] = []
    for name in param_names:
        a_t = pair_a[name][1]
        b_t = pair_b[name][1]
        if a_t.ndim < 2 or b_t.ndim < 2 or a_t.shape[:-2] != b_t.shape[:-2] or a_t.shape[-2] != b_t.shape[-1]:
            raise ValueError(
                f'Incompatible LoRA factor shapes for {name}: A={tuple(a_t.shape)}, B={tuple(b_t.shape)}'
            )
        inferred_ranks.append(int(a_t.shape[-2]))

    adapter_spec_src = policy_manifest.get('adapter_spec') if isinstance(policy_manifest.get('adapter_spec'), Mapping) else {}
    max_inferred_rank = max(inferred_ranks)
    rank = int(lora_rank if lora_rank is not None else (adapter_spec_src.get('rank') or max_inferred_rank))
    if rank < max_inferred_rank:
        raise ValueError(f'Declared lora_rank ({rank}) is smaller than factor rank ({max_inferred_rank})')
    raw_alpha = (
        lora_alpha
        if lora_alpha is not None
        else (adapter_spec_src.get('alpha') if adapter_spec_src.get('alpha') is not None else float(rank))
    )
    alpha = float(raw_alpha)
    if not math.isfinite(alpha) or alpha <= 0:
        raise ValueError(f'lora_alpha must be positive and finite, got {raw_alpha!r}')
    target_scale = alpha / float(rank)

    nnt_tensors: dict[str, torch.Tensor] = {}
    max_preservation_err = 0.0
    probe_gen = torch.Generator(device='cpu').manual_seed(0)
    for name in param_names:
        raw_name, a_raw = pair_a[name]
        _, b_raw = pair_b[name]
        a_in = a_raw.detach().to(device='cpu', dtype=torch.float32).contiguous()
        b_in = b_raw.detach().to(device='cpu', dtype=torch.float32).contiguous()
        if not bool(torch.isfinite(a_in).all()) or not bool(torch.isfinite(b_in).all()):
            raise ValueError(f'Non-finite LoRA factor tensor for {name}')
        mat_scale = _lookup_matrix_scale(scales, raw_name, name, target_scale)
        a_t = a_in
        b_t = b_in
        if abs(float(mat_scale) - target_scale) > 1e-12:
            b_t = (b_t * (float(mat_scale) / target_scale)).contiguous()
        cur_rank = int(a_t.shape[-2])
        if cur_rank < rank:
            a_pad = torch.zeros((*a_t.shape[:-2], rank, a_t.shape[-1]), dtype=torch.float32)
            a_pad[..., :cur_rank, :] = a_t
            b_pad = torch.zeros((*b_t.shape[:-1], rank), dtype=torch.float32)
            b_pad[..., :, :cur_rank] = b_t
            a_t, b_t = a_pad, b_pad
        # Verify exact scaled-delta preservation via O(r*(out+in)) probe contraction (zero dense materialization).
        probe = torch.randn((*a_in.shape[:-2], a_in.shape[-1], 2), generator=probe_gen, dtype=torch.float32)
        expected_y = float(mat_scale) * (b_in @ (a_in @ probe))
        exported_y = float(target_scale) * (b_t @ (a_t @ probe))
        err = float((expected_y - exported_y).abs().max().item())
        if err > max_preservation_err:
            max_preservation_err = err
        if err > 1e-4 * max(1.0, float(expected_y.abs().max().item())):
            raise RuntimeError(f'LoRA weight preservation check failed for {name}: max_abs_err={err}')
        nnt_tensors[f'lora_A.{name}'] = a_t
        nnt_tensors[f'lora_B.{name}'] = b_t

    assert len(nnt_tensors) == 2 * len(param_names), 'Every input LoRA factor pair must be preserved in .nnt output'

    adapter_spec: dict[str, Any] = {
        'schema': ADAPTER_SCHEMA,
        'kind': 'free-lora',
        'rank': int(rank),
        'seed': 0,
        'alpha': float(alpha),
        'parameter_names': param_names,
        'bases': 'free-lora-v1',
    }
    artifact_provenance: dict[str, Any] = {
        'adapter_spec': adapter_spec,
        'source': 'sleep_compiler',
        'package_id': pkg,
    }
    if domain:
        artifact_provenance['domain'] = str(domain)
    if isinstance(policy_manifest.get('effective_policy_sha256'), str) and policy_manifest['effective_policy_sha256']:
        artifact_provenance['effective_policy_sha256'] = policy_manifest['effective_policy_sha256']
    if policy_manifest.get('learner_step') is not None:
        artifact_provenance['learner_step'] = int(policy_manifest['learner_step'])

    artifact = NativeTensorArtifact(
        kind='adapter-coefficients',
        native_identity=dict(identity),
        tensors=nnt_tensors,
        source_artifact_id=None,
        provenance=artifact_provenance,
    )
    artifact_id = native_tensor_artifact_id(artifact)
    artifact_bytes = encode_native_tensor_artifact(artifact)
    decoded_art, verified_id = decode_native_tensor_artifact(artifact_bytes)
    if verified_id != artifact_id:
        raise RuntimeError(f'Encoded .nnt artifact ID mismatch: {verified_id} != {artifact_id}')
    if set(decoded_art.tensors.keys()) != set(nnt_tensors.keys()):
        raise RuntimeError('Decoded .nnt artifact tensor inventory differs from exported factors')

    artifacts_dir = wdir / 'artifacts'
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = artifacts_dir / f'{artifact_id}.nnt'
    write_bytes_durable(artifact_path, artifact_bytes)
    artifact_file_sha = sha256_hex(artifact_bytes)

    trainable_rows_path: Path | None = None
    trainable_rows_sha: str | None = None
    if 'trainable_rows.rows' in trainable_rows_tensors and 'trainable_rows.token_ids' in trainable_rows_tensors:
        from safetensors.torch import save_file

        trainable_rows_path = wdir / TRAINABLE_ROWS_FILENAME
        tr_tmp = trainable_rows_path.with_name(f'.{trainable_rows_path.name}.{os.getpid()}.tmp')
        save_file(
            {
                'trainable_rows.rows': trainable_rows_tensors['trainable_rows.rows'].to(dtype=torch.float32).contiguous(),
                'trainable_rows.token_ids': trainable_rows_tensors['trainable_rows.token_ids'].to(dtype=torch.int64).contiguous(),
            },
            str(tr_tmp),
            metadata={'format': 'pt', 'package_id': pkg},
        )
        os.replace(tr_tmp, trainable_rows_path)
        trainable_rows_sha = sha256_file_hex(trainable_rows_path)

    prev_sleep_state = _read_json_if_exists(wdir / SLEEP_STATE_FILENAME) or {}
    eff_dataset_sha = dataset_sha256 or prev_sleep_state.get('dataset_sha256')
    if not eff_dataset_sha and (wdir / 'package_train_episodes.jsonl').is_file():
        eff_dataset_sha = sha256_file_hex(wdir / 'package_train_episodes.jsonl')
    eff_trained_count = (
        int(trained_episode_count)
        if trained_episode_count is not None
        else (
            int(prev_sleep_state['episode_count'])
            if isinstance(prev_sleep_state.get('episode_count'), (int, float))
            else (
                int(prev_sleep_state['trained_episode_count'])
                if isinstance(prev_sleep_state.get('trained_episode_count'), (int, float))
                else 0
            )
        )
    )

    program_id = f'pkg:{domain}/{pkg}' if domain else f'pkg:{pkg}'
    build_hash = (
        str(policy_manifest.get('effective_policy_sha256') or '').strip()
        or str(eff_dataset_sha or '').strip()
        or artifact_file_sha
    )

    tree = [{'id': 'tree:', 'level': 'tree', 'path': '', 'parent': None}]
    bindings = [{
        'id': 'program',
        'component': f'{program_id}::program',
        'definitionId': 'tree:',
        'contextId': None,
        'origin': 'named',
        'ancestry': ['tree:'],
        'semanticHash': build_hash,
    }]
    artifacts_entries = [{
        'node': 'tree:',
        'artifact': artifact_id,
        'rank': int(rank),
        'parameterization': 'free-lora',
        'requires': [],
    }]
    receipts: dict[str, Any] = {
        'source': 'sleep_compiler',
        'package_id': pkg,
        'artifact_file': f'artifacts/{artifact_id}.nnt',
        'artifact_sha256': artifact_file_sha,
        'parameter_count': len(param_names),
        'lora_rank': int(rank),
        'lora_alpha': _json_number(alpha),
        'trained_episode_count': int(eff_trained_count),
        'weight_preservation_max_error': _json_number(round(float(max_preservation_err), 8)),
        'trainable_rows_preserved': trainable_rows_path is not None,
    }
    if trainable_rows_path is not None and trainable_rows_sha is not None:
        receipts['trainable_rows_file'] = TRAINABLE_ROWS_FILENAME
        receipts['trainable_rows_sha256'] = trainable_rows_sha
    if domain:
        receipts['domain'] = str(domain)
    if eff_dataset_sha:
        receipts['dataset_sha256'] = str(eff_dataset_sha)
    if isinstance(policy_manifest.get('effective_policy_sha256'), str) and policy_manifest['effective_policy_sha256']:
        receipts['effective_policy_sha256'] = policy_manifest['effective_policy_sha256']
    if policy_manifest.get('learner_step') is not None:
        receipts['learner_step'] = int(policy_manifest['learner_step'])

    # Preserve any previously published soft-prompt / soft-skill states in `wdir`
    # so repackaging LoRA factors never wipes out trained continuous Neuralese skills.
    preserved_soft_states: list[dict[str, Any]] = []
    preserved_soft_files: dict[str, str] = {}
    existing_result_path = wdir / 'result.json'
    existing_manifest_path = wdir / 'manifest.json'
    existing_meta: Mapping[str, Any] = {}
    for cand_path in (existing_result_path, existing_manifest_path):
        if cand_path.is_file():
            try:
                loaded_meta = json.loads(cand_path.read_text(encoding='utf-8'))
                if isinstance(loaded_meta, Mapping):
                    existing_meta = loaded_meta
                    break
            except Exception:
                pass
    existing_soft_files_map = (
        existing_meta.get('softStateFiles')
        if isinstance(existing_meta.get('softStateFiles'), Mapping)
        else {}
    )
    existing_binding_ids = {b['id'] for b in bindings}
    for raw_ss in existing_meta.get('softStates') or ():
        if not isinstance(raw_ss, Mapping):
            continue
        sid = str(raw_ss.get('state') or '').strip()
        binding_id = str(raw_ss.get('binding') or '').strip()
        kind = str(raw_ss.get('kind') or 'instructions').strip()
        text_sha = str(raw_ss.get('textSha256') or '').strip()
        if not sid or not binding_id:
            continue
        rel_file = str(existing_soft_files_map.get(sid) or f'states/{sid}.nzs')
        if not (wdir / rel_file).is_file() and not (wdir / f'states/{sid}.nzs').is_file():
            continue
        actual_rel = rel_file if (wdir / rel_file).is_file() else f'states/{sid}.nzs'
        entry: dict[str, Any] = {
            'binding': binding_id,
            'kind': kind,
            'state': sid,
            'textSha256': text_sha,
        }
        if raw_ss.get('target') is not None:
            entry['target'] = raw_ss.get('target')
        preserved_soft_states.append(entry)
        preserved_soft_files[sid] = actual_rel
        if binding_id not in existing_binding_ids:
            bindings.append({
                'id': binding_id,
                'component': f'{program_id}::{binding_id}',
                'definitionId': 'tree:',
                'contextId': None,
                'origin': 'named',
                'ancestry': ['tree:'],
                'semanticHash': text_sha or build_hash,
            })
            existing_binding_ids.add(binding_id)

    manifest_payload = _seal_weights_manifest({
        'schema': WEIGHTS_MANIFEST_SCHEMA,
        'program': {'id': program_id, 'buildHash': build_hash},
        'base': dict(identity),
        'tree': tree,
        'bindings': bindings,
        'artifacts': artifacts_entries,
        'families': [],
        'memberships': [],
        'softStates': preserved_soft_states,
        'scales': {},
        'validatedReductions': [],
        'fallback': 'base',
        'receipts': receipts,
    })
    manifest_path = wdir / 'manifest.json'
    _atomic_write_json(manifest_path, manifest_payload)

    result_payload = {
        'schema': TUNE_BUILD_RESULT_SCHEMA,
        'program': manifest_payload['program'],
        'tree': tree,
        'bindings': bindings,
        'artifacts': artifacts_entries,
        'families': [],
        'memberships': [],
        'softStates': preserved_soft_states,
        'softStateFiles': preserved_soft_files,
        'scales': {},
        'receipt': {
            'base_native_identity': dict(identity),
            'manifest_digest': manifest_payload['digest'],
            **receipts,
        },
    }
    result_path = wdir / 'result.json'
    _atomic_write_json(result_path, result_payload)

    sleep_state_payload = {
        **prev_sleep_state,
        **(dict(extra_sleep_state) if extra_sleep_state else {}),
        'schema': SLEEP_STATE_SCHEMA,
        'package_id': pkg,
        **({'domain': str(domain)} if domain else {}),
        'updated_at': _utc_now_iso(),
        'status': 'trained',
        'trained_episode_count': int(eff_trained_count),
        **({'dataset_sha256': str(eff_dataset_sha)} if eff_dataset_sha else {}),
        'lora_rank': int(rank),
        'lora_alpha': _json_number(alpha),
        'parameter_count': len(param_names),
        'artifact_id': artifact_id,
        'artifact_path': f'artifacts/{artifact_id}.nnt',
        'manifest_path': manifest_path.name,
        'result_path': result_path.name,
        'manifest_digest': manifest_payload['digest'],
        'factors_source_file': factors_path.name,
    }
    sleep_state_path = wdir / SLEEP_STATE_FILENAME
    _atomic_write_json(sleep_state_path, sleep_state_payload)

    cleaned_scratch: list[str] = []
    if cleanup_weights_scratch:
        # Keep `packages/<pkg>/.natlang/weights/` lean (no multi-hundred-MB scratch copied by RL `shutil.copytree`).
        for fname in (
            'package_train_episodes.jsonl',
            '.package_train_episodes.jsonl.tmp',
            'chains_train.pkl',
            'chains_train.pkl.tmp',
            'teacher_topk_sidecar.jsonl',
            '.teacher_topk_sidecar.jsonl.tmp',
        ):
            target = wdir / fname
            if target.is_file():
                target.unlink()
                cleaned_scratch.append(fname)
        for dname in ('adapter', 'factors'):
            target_dir = wdir / dname
            if target_dir.is_dir():
                shutil.rmtree(target_dir)
                cleaned_scratch.append(f'{dname}/')
        # Prune superseded `.nnt` artifacts unreferenced by the freshly written manifest so
        # repeated Sleep Compiler retrains don't leak ~185 MB/package on disk or in RL copytrees.
        for stale_nnt in sorted(artifacts_dir.glob('*.nnt')):
            if stale_nnt.name != artifact_path.name:
                stale_nnt.unlink()
                cleaned_scratch.append(f'artifacts/{stale_nnt.name}')

    return {
        'package_id': pkg,
        'domain': domain,
        'artifact_id': artifact_id,
        'artifact_path': str(artifact_path),
        'manifest_path': str(manifest_path),
        'result_path': str(result_path),
        'sleep_state_path': str(sleep_state_path),
        'manifest_digest': manifest_payload['digest'],
        'lora_rank': int(rank),
        'lora_alpha': _json_number(alpha),
        'parameter_count': len(param_names),
        'trained_episode_count': int(eff_trained_count),
        'weight_preservation_max_error': _json_number(round(float(max_preservation_err), 8)),
        'trainable_rows_preserved': trainable_rows_path is not None,
        **({'trainable_rows_path': str(trainable_rows_path), 'trainable_rows_sha256': trainable_rows_sha} if trainable_rows_path is not None else {}),
        'base_native_identity': dict(identity),
        'cleaned_scratch': cleaned_scratch,
    }


def merge_soft_states_into_weights_dir(
    weights_dir: Path,
    *,
    package_id: str,
    soft_states: Sequence[Mapping[str, Any]],
    source_states_dir: Path,
    source_artifacts_dir: Path | None = None,
    base_native_identity: Mapping[str, Any],
    domain: str | None = None,
    receipt_extra: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Atomically merge trained continuous Neuralese soft-prompt / soft-skill states into ``weights_dir``.

    Preserves any existing LoRA ``artifacts`` in ``weights_dir`` (or creates a valid rank-0 pure soft-skill
    ``natlang.adapters/v1`` + ``natlang.tune.build-result/1`` release when no LoRA artifacts exist), copies
    the ``states/<id>.nzs`` dependency closure (plus any supporting ``.nnt`` artifacts), updates/merges
    ``softStates`` and ``softStateFiles`` by ``(binding, kind, target)``, and seals the manifest digest.
    """
    wdir = Path(weights_dir).resolve()
    wdir.mkdir(parents=True, exist_ok=True)
    states_dir = wdir / 'states'
    states_dir.mkdir(parents=True, exist_ok=True)
    artifacts_dir = wdir / 'artifacts'

    identity = {k: str(base_native_identity[k]) for k in NATIVE_IDENTITY_KEYS if base_native_identity.get(k)}
    if len(identity) != len(NATIVE_IDENTITY_KEYS):
        missing = [k for k in NATIVE_IDENTITY_KEYS if k not in identity]
        raise ValueError(f'base_native_identity missing required keys: {missing}')

    # Load any existing manifest/result to preserve LoRA artifacts, families, memberships, and unrelated soft states.
    existing_manifest: dict[str, Any] = {}
    existing_result: dict[str, Any] = {}
    for path, target in ((wdir / 'manifest.json', existing_manifest), (wdir / 'result.json', existing_result)):
        if path.is_file():
            try:
                loaded = json.loads(path.read_text(encoding='utf-8'))
                if isinstance(loaded, dict) and loaded.get('schema') in (WEIGHTS_MANIFEST_SCHEMA, TUNE_BUILD_RESULT_SCHEMA):
                    target.update(loaded)
            except Exception:
                pass

    program_id = (
        str((existing_manifest.get('program') or {}).get('id') or '').strip()
        or (f'pkg:{domain}/{package_id}' if domain else f'pkg:{package_id}')
    )
    tree = list(existing_manifest.get('tree') or [{'id': 'tree:', 'level': 'tree', 'path': '', 'parent': None}])
    artifacts_entries = list(existing_manifest.get('artifacts') or [])
    families = list(existing_manifest.get('families') or [])
    memberships = list(existing_manifest.get('memberships') or [])
    scales = dict(existing_manifest.get('scales') or {})
    validated_reductions = list(existing_manifest.get('validatedReductions') or [])

    # Merge softStates keyed by (binding, kind, target) so refreshed soft skills supersede stale ones cleanly.
    merged_by_key: dict[tuple[str, str, str | None], dict[str, Any]] = {}
    merged_files: dict[str, str] = {}
    existing_files_map = existing_result.get('softStateFiles') if isinstance(existing_result.get('softStateFiles'), Mapping) else {}
    for raw_ss in (existing_result.get('softStates') or existing_manifest.get('softStates') or ()):
        if not isinstance(raw_ss, Mapping):
            continue
        sid = str(raw_ss.get('state') or '').strip()
        binding_id = str(raw_ss.get('binding') or '').strip()
        kind = str(raw_ss.get('kind') or 'instructions').strip()
        target = raw_ss.get('target') if isinstance(raw_ss.get('target'), str) else None
        if not sid or not binding_id:
            continue
        rel = str(existing_files_map.get(sid) or f'states/{sid}.nzs')
        if not (wdir / rel).is_file():
            continue
        entry: dict[str, Any] = {
            'binding': binding_id,
            'kind': kind,
            'state': sid,
            'textSha256': str(raw_ss.get('textSha256') or ''),
        }
        if target is not None:
            entry['target'] = target
        merged_by_key[(binding_id, kind, target)] = entry
        merged_files[sid] = rel

    # Publish ONLY the active final `.nzs` soft states (never intermediate optimizer step `.nzs`
    # snapshots or `.nnt` gradient artifacts). Strip any multi-step optimizer `derivation` chain
    # from real `.nzs` blocks so every published state is a clean, standalone, content-addressed
    # release block verified by `hydrateReleaseObjects` without carrying GBs of training lineage.
    src_states = Path(source_states_dir).resolve()
    copied_states: list[str] = []
    added_ids: list[str] = []

    def _materialize_standalone_state(src_path: Path, expected_id: str) -> tuple[str, Path]:
        raw = src_path.read_bytes()
        try:
            import dataclasses
            from natlang_neuralese.serve.store import decode_native_state, encode_native_state, native_state_id

            block, _actual_id = decode_native_state(raw)
            if getattr(block, 'derivation', None) is not None:
                standalone = dataclasses.replace(block, derivation=None)
                new_id = str(native_state_id(standalone))
                dst = states_dir / f'{new_id}.nzs'
                encoded = encode_native_state(standalone)
                if not dst.is_file() or dst.stat().st_size != len(encoded):
                    dst.write_bytes(encoded)
                return new_id, dst
        except Exception:
            pass
        dst = states_dir / f'{expected_id}.nzs'
        if not dst.is_file() or dst.stat().st_size != src_path.stat().st_size:
            shutil.copy2(src_path, dst)
        return expected_id, dst

    for raw_ss in soft_states:
        sid = str(raw_ss.get('state') or '').strip()
        binding_id = str(raw_ss.get('binding') or '').strip()
        kind = str(raw_ss.get('kind') or 'instructions').strip()
        target = raw_ss.get('target') if isinstance(raw_ss.get('target'), str) else None
        text_sha = str(raw_ss.get('textSha256') or '').strip()
        if not sid or not binding_id:
            raise ValueError(f'soft_state entry missing state or binding: {raw_ss}')
        src_nzs = src_states / f'{sid}.nzs'
        if src_nzs.is_file():
            published_id, _ = _materialize_standalone_state(src_nzs, sid)
        elif (states_dir / f'{sid}.nzs').is_file():
            published_id = sid
        else:
            raise FileNotFoundError(f'missing soft state payload {src_nzs}')
        rel = f'states/{published_id}.nzs'
        copied_states.append(rel)
        entry = {
            'binding': binding_id,
            'kind': kind,
            'state': published_id,
            'textSha256': text_sha,
        }
        if target is not None:
            entry['target'] = target
        merged_by_key[(binding_id, kind, target)] = entry
        merged_files[published_id] = rel
        added_ids.append(published_id)

    merged_soft_states = [merged_by_key[k] for k in sorted(merged_by_key.keys(), key=lambda t: (t[0], t[1], t[2] or ''))]
    active_state_ids = {item['state'] for item in merged_soft_states}
    merged_files = {sid: rel for sid, rel in sorted(merged_files.items()) if sid in active_state_ids}

    # Copy ONLY `.nnt` artifacts explicitly referenced by manifest LoRA artifacts/families (if any).
    referenced_artifact_ids = {
        str(a.get('artifact') or '').strip()
        for a in (*artifacts_entries, *families)
        if isinstance(a, Mapping) and str(a.get('artifact') or '').strip()
    }
    if source_artifacts_dir is not None and Path(source_artifacts_dir).is_dir() and referenced_artifact_ids:
        src_arts = Path(source_artifacts_dir).resolve()
        artifacts_dir.mkdir(parents=True, exist_ok=True)
        for aid in sorted(referenced_artifact_ids):
            src_nnt = src_arts / f'{aid}.nnt'
            if src_nnt.is_file():
                dst = artifacts_dir / src_nnt.name
                if not dst.is_file() or dst.stat().st_size != src_nnt.stat().st_size:
                    shutil.copy2(src_nnt, dst)

    # Remove orphaned `.nzs` and `.nnt` files in `weights_dir` not referenced by the active manifest.
    if states_dir.is_dir():
        for nzs in list(states_dir.glob('*.nzs')):
            if nzs.stem not in active_state_ids:
                try:
                    nzs.unlink()
                except OSError:
                    pass
    if artifacts_dir.is_dir():
        for nnt in list(artifacts_dir.glob('*.nnt')):
            if nnt.stem not in referenced_artifact_ids:
                try:
                    nnt.unlink()
                except OSError:
                    pass

    bindings_by_id: dict[str, dict[str, Any]] = {}
    for b in existing_manifest.get('bindings') or ():
        if isinstance(b, Mapping) and b.get('id'):
            bindings_by_id[str(b['id'])] = dict(b)
    for item in merged_soft_states:
        bid = item['binding']
        if bid not in bindings_by_id:
            bindings_by_id[bid] = {
                'id': bid,
                'component': f'{program_id}::{bid}',
                'definitionId': 'tree:',
                'contextId': None,
                'origin': 'named',
                'ancestry': ['tree:'],
                'semanticHash': item['textSha256'] or sha256_hex(bid.encode('utf-8')),
            }
    bindings = [bindings_by_id[k] for k in sorted(bindings_by_id.keys())]

    build_hash = sha256_hex(
        canonical_json_bytes({
            'program': program_id,
            'artifacts': artifacts_entries,
            'softStates': merged_soft_states,
        })
    )
    receipts: dict[str, Any] = {
        **(dict(existing_manifest.get('receipts') or {})),
        'soft_skill_rl_updated_at': _utc_now_iso(),
        'soft_state_count': len(merged_soft_states),
        'soft_state_ids': sorted(active_state_ids),
        **(dict(receipt_extra) if receipt_extra else {}),
    }
    if domain:
        receipts['domain'] = str(domain)
    receipts['package_id'] = str(package_id)

    manifest_payload = _seal_weights_manifest({
        'schema': WEIGHTS_MANIFEST_SCHEMA,
        'program': {'id': program_id, 'buildHash': build_hash},
        'base': dict(identity),
        'tree': tree,
        'bindings': bindings,
        'artifacts': artifacts_entries,
        'families': families,
        'memberships': memberships,
        'softStates': merged_soft_states,
        'scales': scales,
        'validatedReductions': validated_reductions,
        'fallback': 'base',
        'receipts': receipts,
    })
    manifest_path = wdir / 'manifest.json'
    _atomic_write_json(manifest_path, manifest_payload)

    result_payload = {
        'schema': TUNE_BUILD_RESULT_SCHEMA,
        'program': manifest_payload['program'],
        'tree': tree,
        'bindings': bindings,
        'artifacts': artifacts_entries,
        'families': families,
        'memberships': memberships,
        'softStates': merged_soft_states,
        'softStateFiles': merged_files,
        'scales': scales,
        'receipt': {
            'base_native_identity': dict(identity),
            'manifest_digest': manifest_payload['digest'],
            **receipts,
        },
    }
    result_path = wdir / 'result.json'
    _atomic_write_json(result_path, result_payload)

    return {
        'package_id': package_id,
        'domain': domain,
        'weights_dir': str(wdir),
        'manifest_path': str(manifest_path),
        'result_path': str(result_path),
        'manifest_digest': manifest_payload['digest'],
        'soft_state_count': len(merged_soft_states),
        'added_soft_states': added_ids,
        'copied_state_files': len(copied_states),
        'preserved_lora_artifacts': len(artifacts_entries),
    }


def _normalize_package_factor_map(
    raw_factors: Mapping[str, Any],
) -> dict[str, tuple[Any, Any]]:
    """Normalize per-package LoRA factors into ``{param_name: (B, A)}`` (FP32 CPU, ``Delta W = B @ A``).

    Accepts either:
      - ``{param_name: (B, A)}`` tuples (matching ``natlang_neuralese.tune.learned.meta_bank``)
      - ``{'lora_A.<name>': A, 'lora_B.<name>': B}`` flat factor dicts (``.nnt`` / safetensors layout)
    """
    import torch

    if not isinstance(raw_factors, Mapping):
        raise ValueError('package factors must be a mapping')
    has_prefixed = any(isinstance(k, str) and (k.startswith('lora_A.') or k.startswith('lora_B.')) for k in raw_factors)
    if has_prefixed:
        pair_a: dict[str, torch.Tensor] = {}
        pair_b: dict[str, torch.Tensor] = {}
        for k, v in raw_factors.items():
            if not isinstance(k, str) or not torch.is_tensor(v):
                continue
            if k.startswith('lora_A.'):
                pair_a[k[len('lora_A.'):]] = v.detach().to(device='cpu', dtype=torch.float32).contiguous()
            elif k.startswith('lora_B.'):
                pair_b[k[len('lora_B.'):]] = v.detach().to(device='cpu', dtype=torch.float32).contiguous()
        common = sorted(set(pair_a) & set(pair_b))
        out: dict[str, tuple[torch.Tensor, torch.Tensor]] = {}
        for name in common:
            b_t, a_t = pair_b[name], pair_a[name]
            if b_t.shape[-1] != a_t.shape[-2]:
                raise ValueError(f'Incompatible LoRA factor shapes for {name}: B={tuple(b_t.shape)}, A={tuple(a_t.shape)}')
            out[name] = (b_t, a_t)
        return out

    out = {}
    for name, pair in raw_factors.items():
        if not (isinstance(pair, (tuple, list)) and len(pair) == 2):
            raise ValueError(f'Expected (B, A) tensor pair for {name!r}')
        b_t = pair[0].detach().to(device='cpu', dtype=torch.float32).contiguous()
        a_t = pair[1].detach().to(device='cpu', dtype=torch.float32).contiguous()
        if b_t.shape[-1] != a_t.shape[-2]:
            raise ValueError(f'Incompatible (B, A) shapes for {name!r}: B={tuple(b_t.shape)}, A={tuple(a_t.shape)}')
        out[str(name)] = (b_t, a_t)
    return out


def load_domain_package_nnt_factors(
    domain_root: Path,
) -> tuple[dict[str, dict[str, tuple[Any, Any]]], dict[str, dict[str, Any]]]:
    """Load trained per-package ``.nnt`` LoRA factor deltas ``{pkg: {param: (B_scaled, A)}}`` from a domain."""
    domain_root = Path(domain_root).resolve()
    packages = _discover_domain_packages(domain_root)
    candidate_nnts: list[tuple[str, Path]] = []
    for pkg in packages:
        wdir = domain_root / 'packages' / pkg / '.natlang' / 'weights'
        if not wdir.is_dir():
            continue
        nnt_path: Path | None = None
        for doc_name in ('manifest.json', 'result.json', SLEEP_STATE_FILENAME):
            doc = _read_json_if_exists(wdir / doc_name)
            if not isinstance(doc, Mapping):
                continue
            arts = doc.get('artifacts')
            if isinstance(arts, list):
                for entry in arts:
                    aid = entry.get('artifact') if isinstance(entry, Mapping) else None
                    if isinstance(aid, str) and aid.strip():
                        cand = wdir / 'artifacts' / f'{aid}.nnt'
                        if cand.is_file():
                            nnt_path = cand
                            break
            if nnt_path is None and isinstance(doc.get('artifact_id'), str):
                cand = wdir / 'artifacts' / f"{doc['artifact_id']}.nnt"
                if cand.is_file():
                    nnt_path = cand
            if nnt_path is not None:
                break
        if nnt_path is None and (wdir / 'artifacts').is_dir():
            nnts = sorted((wdir / 'artifacts').glob('*.nnt'))
            if nnts:
                nnt_path = nnts[-1]
        if nnt_path is not None:
            candidate_nnts.append((pkg, nnt_path))

    if not candidate_nnts:
        return {}, {}

    from natlang_neuralese.model.native_artifact import decode_native_tensor_artifact

    factors_by_pkg: dict[str, dict[str, tuple[Any, Any]]] = {}
    meta_by_pkg: dict[str, dict[str, Any]] = {}
    for pkg, nnt_path in candidate_nnts:
        artifact, artifact_id = decode_native_tensor_artifact(nnt_path.read_bytes())
        if artifact.kind != 'adapter-coefficients':
            continue
        spec = (artifact.provenance or {}).get('adapter_spec') if isinstance(artifact.provenance, Mapping) else {}
        if not isinstance(spec, Mapping):
            spec = {}
        norm = _normalize_package_factor_map(artifact.tensors)
        if not norm:
            continue
        sample_rank = int(next(iter(norm.values()))[1].shape[-2])
        rank = int(spec.get('rank') or sample_rank)
        alpha = float(spec.get('alpha') if spec.get('alpha') is not None else rank)
        scale = alpha / float(max(rank, 1))
        if abs(scale - 1.0) > 1e-12:
            norm = {k: ((b * scale).contiguous(), a) for k, (b, a) in norm.items()}
        factors_by_pkg[pkg] = norm
        meta_by_pkg[pkg] = {
            'artifact_id': artifact_id,
            'artifact_path': str(nnt_path),
            'rank': rank,
            'alpha': alpha,
            'native_identity': dict(artifact.native_identity),
        }
    return factors_by_pkg, meta_by_pkg


def build_or_update_domain_meta_bank(
    domain_root: Path | str,
    package_factors_by_pkg: Mapping[str, Mapping[str, Any]] | None = None,
    out_dir: Path | str | None = None,
    *,
    basis_rank: int = 32,
    max_components: int = 32,
) -> dict[str, Any]:
    """Compute a Hierarchical Lexical LoRA + SVD shared-basis Meta-Bank across trained domain packages.

    Reuses ``natlang_neuralese.tune.learned.meta_bank._root``, ``bank.orthonormalize``, and ``gates.factor_sq_norm``
    to extract exact QR-orthonormal left/right principal directions ``(U_shared, V_shared)`` per target matrix
    from per-package LoRA factors ``(B, A)`` without dense ``[out, in]`` materialization, then decomposes the
    cross-package projected cores into a low-DOF component basis saved as ``meta_bank.pt`` +
    ``meta_bank_manifest.json`` under ``<domain_root>/.natlang/meta-bank/``.
    """
    dom = Path(domain_root).resolve()
    target_dir = Path(out_dir).resolve() if out_dir is not None else (dom / '.natlang' / 'meta-bank')

    pkg_meta: dict[str, dict[str, Any]] = {}
    if package_factors_by_pkg is None:
        normalized, pkg_meta = load_domain_package_nnt_factors(dom)
    else:
        normalized = {
            str(pkg): _normalize_package_factor_map(fmap)
            for pkg, fmap in package_factors_by_pkg.items()
        }
        normalized = {k: v for k, v in normalized.items() if v}

    sorted_pkgs = sorted(normalized.keys())
    if len(sorted_pkgs) < 2:
        return {
            'built': False,
            'reason': 'fewer_than_two_packages',
            'domain': dom.name,
            'package_count': len(sorted_pkgs),
            'packages': sorted_pkgs,
        }

    common_names = sorted(set.intersection(*(set(normalized[p].keys()) for p in sorted_pkgs)))
    if not common_names:
        return {
            'built': False,
            'reason': 'no_common_parameters',
            'domain': dom.name,
            'package_count': len(sorted_pkgs),
            'packages': sorted_pkgs,
        }

    import torch
    from natlang_neuralese.tune.gates import factor_sq_norm
    from natlang_neuralese.tune.learned.bank import orthonormalize
    from natlang_neuralese.tune.learned.meta_bank import _root

    u_shared: dict[str, torch.Tensor] = {}
    v_shared: dict[str, torch.Tensor] = {}
    basis_ranks: dict[str, int] = {}
    explained_by_layer: dict[str, float] = {}
    cores_by_pkg: dict[str, dict[str, torch.Tensor]] = {p: {} for p in sorted_pkgs}
    total_energy_all = 0.0
    captured_energy_all = 0.0

    for name in common_names:
        lefts: list[torch.Tensor] = []
        rights: list[torch.Tensor] = []
        layer_total = 0.0
        for pkg in sorted_pkgs:
            b_t, a_t = normalized[pkg][name]
            lefts.append(b_t @ _root(a_t @ a_t.transpose(-2, -1)))
            rights.append(a_t.transpose(-2, -1) @ _root(b_t.transpose(-2, -1) @ b_t))
            layer_total += float(factor_sq_norm(b_t, a_t))

        stacked_l = torch.cat(lefts, dim=-1)
        stacked_r = torch.cat(rights, dim=-1)
        eff_r = min(
            int(basis_rank),
            int(stacked_l.shape[-1]),
            int(stacked_l.shape[-2]),
            int(stacked_r.shape[-2]),
        )
        if eff_r < 1:
            raise ValueError(f'{name}: unable to extract positive shared basis rank')
        u_raw = torch.linalg.svd(stacked_l.double(), full_matrices=False)[0][..., :eff_r].float()
        v_raw = torch.linalg.svd(stacked_r.double(), full_matrices=False)[0][..., :eff_r].float()
        u_m = orthonormalize(u_raw)[0].contiguous()
        v_m = orthonormalize(v_raw)[0].contiguous()
        u_shared[name] = u_m
        v_shared[name] = v_m
        basis_ranks[name] = int(eff_r)

        layer_captured = 0.0
        for pkg in sorted_pkgs:
            b_t, a_t = normalized[pkg][name]
            core = (u_m.transpose(-2, -1) @ b_t) @ (a_t @ v_m)
            cores_by_pkg[pkg][name] = core.contiguous()
            layer_captured += float(core.pow(2).sum().item())

        total_energy_all += layer_total
        captured_energy_all += layer_captured
        ratio = layer_captured / max(layer_total, 1e-30)
        explained_by_layer[name] = round(min(1.0, max(0.0, float(ratio))), 6)

    total_explained = round(min(1.0, max(0.0, float(captured_energy_all / max(total_energy_all, 1e-30)))), 6)

    # Cross-package principal directions in shared-basis core coordinates (exact low-DOF subspace).
    core_shapes = {name: tuple(cores_by_pkg[sorted_pkgs[0]][name].shape) for name in common_names}
    rows = [
        torch.cat([cores_by_pkg[pkg][name].reshape(-1) for name in common_names])
        for pkg in sorted_pkgs
    ]
    x_mat = torch.stack(rows, dim=0)
    _, s_vals, vh = torch.linalg.svd(x_mat.double(), full_matrices=False)
    s2 = s_vals.pow(2)
    s2_sum = float(s2.sum().item())
    comp_shares = [round(float(v), 6) for v in (s2 / max(s2_sum, 1e-30)).tolist()]
    num_components = max(1, min(int(max_components), int(len(s_vals))))

    component_cores: list[dict[str, torch.Tensor]] = []
    for k in range(num_components):
        vec = vh[k].float()
        offset = 0
        comp: dict[str, torch.Tensor] = {}
        for name in common_names:
            shape = core_shapes[name]
            numel = int(torch.Size(shape).numel())
            comp[name] = vec[offset:offset + numel].reshape(shape).contiguous()
            offset += numel
        component_cores.append(comp)

    vh_k = vh[:num_components]
    pkg_coeffs: dict[str, torch.Tensor] = {}
    for idx, pkg in enumerate(sorted_pkgs):
        pkg_coeffs[pkg] = (x_mat[idx].double() @ vh_k.transpose(-2, -1)).float().contiguous()
    mean_coeffs = torch.stack([pkg_coeffs[p] for p in sorted_pkgs], dim=0).mean(dim=0).contiguous()

    identities = [m['native_identity'] for m in pkg_meta.values() if isinstance(m.get('native_identity'), Mapping)]
    shared_identity = identities[0] if (identities and all(id_ == identities[0] for id_ in identities)) else None

    target_dir.mkdir(parents=True, exist_ok=True)
    pt_path = target_dir / META_BANK_PT_FILENAME
    pt_tmp = pt_path.with_name(f'.{pt_path.name}.{os.getpid()}.tmp')
    bank_payload: dict[str, Any] = {
        'schema': META_BANK_SCHEMA,
        'domain': dom.name,
        'packages': sorted_pkgs,
        'parameter_names': common_names,
        'basis_rank': int(basis_rank),
        'basis_ranks': basis_ranks,
        'num_components': int(num_components),
        'U_shared': u_shared,
        'V_shared': v_shared,
        'component_cores': component_cores,
        'component_singular_values': s_vals[:num_components].float().contiguous(),
        'package_coefficients': pkg_coeffs,
        'mean_coefficients': mean_coeffs,
        'explained_variance_ratio': explained_by_layer,
        'total_explained_variance_ratio': total_explained,
        'native_identity': shared_identity,
    }
    torch.save(bank_payload, pt_tmp)
    os.replace(pt_tmp, pt_path)
    pt_sha = sha256_file_hex(pt_path)

    sb_export = _export_sglang_meta_bank_artifacts(
        domain_root=dom,
        target_dir=target_dir,
        u_shared=u_shared,
        v_shared=v_shared,
        basis_ranks=basis_ranks,
        cores_by_pkg=cores_by_pkg,
        pkg_coeffs=pkg_coeffs,
        meta_bank_sha256=pt_sha,
    )

    manifest_payload: dict[str, Any] = {
        'schema': META_BANK_SCHEMA,
        'updated_at': _utc_now_iso(),
        'domain': dom.name,
        'package_count': len(sorted_pkgs),
        'packages': sorted_pkgs,
        'parameter_names': common_names,
        'basis_rank': int(basis_rank),
        'basis_ranks': basis_ranks,
        'num_components': int(num_components),
        'explained_variance_ratio': explained_by_layer,
        'total_explained_variance_ratio': total_explained,
        'component_variance_share': comp_shares[:num_components],
        'meta_bank_pt': META_BANK_PT_FILENAME,
        'meta_bank_sha256': pt_sha,
        **({'native_identity': shared_identity} if shared_identity is not None else {}),
        **({'source_artifacts': {p: pkg_meta[p]['artifact_id'] for p in sorted_pkgs if p in pkg_meta}} if pkg_meta else {}),
        **sb_export,
    }
    manifest_path = target_dir / META_BANK_MANIFEST_FILENAME
    _atomic_write_json(manifest_path, manifest_payload)

    return {
        'built': True,
        'meta_bank_path': str(pt_path),
        'manifest_path': str(manifest_path),
        **manifest_payload,
    }


def _select_sglang_compatible_targets(
    u_shared: Mapping[str, Any],
    v_shared: Mapping[str, Any],
) -> tuple[dict[str, Any], dict[str, Any], list[str]]:
    """Filter shared-basis targets to those mapped by `ADAPTER_MODULES` with valid fused-module offsets."""
    from natlang_neuralese.export.native_hf import ADAPTER_MODULES
    from natlang_neuralese.serve.shared_basis_bca import _TARGET_RE

    parsed: dict[str, tuple[str, str, str | None]] = {}
    skipped: list[str] = []
    for name in sorted(u_shared):
        if name not in v_shared:
            skipped.append(name)
            continue
        m = _TARGET_RE.fullmatch(name)
        if m is None or m.group(2) not in ADAPTER_MODULES:
            skipped.append(name)
            continue
        layer, sub = m.group(1), m.group(2)
        _mod, part = ADAPTER_MODULES[sub]
        parsed[name] = (layer, sub, part)

    present = {(layer, sub) for layer, sub, _ in parsed.values()}
    kept_u: dict[str, Any] = {}
    kept_v: dict[str, Any] = {}
    for name, (layer, _sub, part) in parsed.items():
        if part == 'k' and (layer, 'self_attn.q_proj') not in present:
            skipped.append(name)
            continue
        if part == 'v' and (
            (layer, 'self_attn.q_proj') not in present or (layer, 'self_attn.k_proj') not in present
        ):
            skipped.append(name)
            continue
        if part == 'up' and (layer, 'feed_forward.w1') not in present:
            skipped.append(name)
            continue
        kept_u[name] = u_shared[name]
        kept_v[name] = v_shared[name]
    return kept_u, kept_v, sorted(skipped)


def _pack_cores_for_sglang_layout(
    cores_by_target: Mapping[str, Any],
    layout: Mapping[str, list[dict[str, Any]]],
) -> dict[str, Any]:
    """Pack per-target `[r, r]` cores into SGLang `{module}.C` FP32 tensors using `pack_sglang_shared_basis_cores`."""
    import torch
    from natlang_neuralese.serve.shared_basis_bca import pack_sglang_shared_basis_cores

    part_ranks = {int(p['rank']) for parts in layout.values() for p in parts if p['target'] in cores_by_target}
    if len(part_ranks) == 1:
        single_r = next(iter(part_ranks))
        return pack_sglang_shared_basis_cores([(dict(cores_by_target), 1.0, single_r)], dict(layout))

    packed: dict[str, torch.Tensor] = {}
    for mod, parts in layout.items():
        total_rank = sum(int(p['rank']) for p in parts)
        c_mod = torch.zeros((total_rank, total_rank), dtype=torch.float32)
        touched = False
        for p in parts:
            tname = p['target']
            if tname not in cores_by_target:
                continue
            r = int(p['rank'])
            col = int(p['col'])
            core = cores_by_target[tname].detach().to(device='cpu', dtype=torch.float32).reshape(r, r)
            c_mod[col:col + r, col:col + r] = core
            touched = True
        if touched:
            packed[f'{mod}.C'] = c_mod.contiguous()
    return packed


def _write_package_shared_basis_core(
    *,
    weights_dir: Path,
    package_id: str,
    domain: str,
    cores: Mapping[str, Any],
    basis_ranks: Mapping[str, int],
    coefficients: Any | None = None,
    meta_bank_sha256: str | None = None,
    basis_content_sha256: str | None = None,
    shared_basis_layout: Mapping[str, list[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    """Atomically write compact `[R, R]` C-cores in BOTH Python metadata (`shared_basis_core.pt`) and
    exact SGLang safetensors format (`shared_basis_core_fp32.safetensors` containing `{module}.C` FP32
    tensors directly consumable by `sglang_actor._sglang_shared_basis_file`).
    """
    import torch

    wdir = Path(weights_dir).resolve()
    wdir.mkdir(parents=True, exist_ok=True)
    cpu_cores = {
        str(k): v.detach().to(device='cpu', dtype=torch.float32).contiguous()
        for k, v in cores.items()
    }
    packed_cores = (
        _pack_cores_for_sglang_layout(cpu_cores, shared_basis_layout)
        if shared_basis_layout else {}
    )
    safetensors_path: Path | None = None
    safetensors_sha: str | None = None
    if packed_cores:
        from safetensors.torch import save_file

        safetensors_path = wdir / SHARED_BASIS_CORE_SAFETENSORS_FILENAME
        st_tmp = safetensors_path.with_name(f'.{safetensors_path.name}.{os.getpid()}.tmp')
        st_meta = {
            'format': 'pt',
            'natlang_schema': SHARED_BASIS_CORE_SAFETENSORS_SCHEMA,
            'package_id': str(package_id),
            'domain': str(domain),
        }
        if meta_bank_sha256:
            st_meta['meta_bank_sha256'] = str(meta_bank_sha256)
        if basis_content_sha256:
            st_meta['basis_content_sha256'] = str(basis_content_sha256)
        save_file({k: v.contiguous() for k, v in packed_cores.items()}, str(st_tmp), metadata=st_meta)
        os.replace(st_tmp, safetensors_path)
        safetensors_sha = sha256_file_hex(safetensors_path)

    core_path = wdir / SHARED_BASIS_CORE_FILENAME
    core_tmp = core_path.with_name(f'.{core_path.name}.{os.getpid()}.tmp')
    payload: dict[str, Any] = {
        'schema': SHARED_BASIS_CORE_SCHEMA,
        'package_id': str(package_id),
        'domain': str(domain),
        'meta_bank_sha256': meta_bank_sha256,
        'basis_content_sha256': basis_content_sha256,
        'basis_ranks': {str(k): int(v) for k, v in basis_ranks.items()},
        'cores': cpu_cores,
        'packed_cores': packed_cores,
        **(
            {'safetensors_file': SHARED_BASIS_CORE_SAFETENSORS_FILENAME, 'safetensors_sha256': safetensors_sha}
            if safetensors_path is not None and safetensors_sha is not None else {}
        ),
        **(
            {'coefficients': coefficients.detach().to(device='cpu', dtype=torch.float32).contiguous()}
            if coefficients is not None and torch.is_tensor(coefficients) else {}
        ),
    }
    torch.save(payload, core_tmp)
    os.replace(core_tmp, core_path)
    out: dict[str, Any] = {
        'path': str(core_path),
        'sha256': sha256_file_hex(core_path),
        'parameter_count': len(cpu_cores),
        'packed_modules': sorted(packed_cores.keys()),
        'sglang_ready': safetensors_path is not None,
    }
    if safetensors_path is not None and safetensors_sha is not None:
        out['safetensors_path'] = str(safetensors_path)
        out['safetensors_sha256'] = safetensors_sha
    return out


def _verify_sglang_shared_basis_roundtrip(
    *,
    sb_path: Path,
    layout: Mapping[str, list[dict[str, Any]]],
    u_shared: Mapping[str, Any],
    v_shared: Mapping[str, Any],
    exported_cores: Mapping[str, Mapping[str, Any]],
    cores_by_pkg: Mapping[str, Mapping[str, Any]],
) -> float:
    """Verify that exported `shared_basis_fp32.safetensors` + per-package `shared_basis_core_fp32.safetensors`
    reproduce `sum_p U_p C_p V_p^T` on every packed SGLang module with zero silent weight drop.
    """
    import torch
    from safetensors.torch import load_file

    sb_tensors = load_file(str(sb_path))
    max_err = 0.0
    gen = torch.Generator(device='cpu').manual_seed(17)
    for pkg, info in exported_cores.items():
        st_path = info.get('safetensors_path')
        if not st_path:
            continue
        c_tensors = load_file(str(st_path))
        pkg_cores = cores_by_pkg.get(pkg) or {}
        for mod, parts in layout.items():
            u_key, v_key, c_key = f'{mod}.U', f'{mod}.V', f'{mod}.C'
            if c_key not in c_tensors:
                raise RuntimeError(f'SGLang core safetensors for {pkg} missing packed module {c_key}')
            u_mod = sb_tensors[u_key].float()
            v_mod = sb_tensors[v_key].float()
            c_mod = c_tensors[c_key].float()
            in_dim = int(v_mod.shape[0])
            x = torch.randn((2, in_dim), generator=gen, dtype=torch.float32)
            # Packed SGLang forward: x @ V @ C^T @ U^T
            y_packed = ((x @ v_mod) @ c_mod.transpose(0, 1)) @ u_mod.transpose(0, 1)
            y_ref = torch.zeros((2, int(u_mod.shape[0])), dtype=torch.float32)
            for p in parts:
                tname = p['target']
                if tname not in pkg_cores:
                    continue
                off = int(p['offset'])
                out_w = int(p['out'])
                u_p = u_shared[tname].detach().to(device='cpu', dtype=torch.float32)
                v_p = v_shared[tname].detach().to(device='cpu', dtype=torch.float32)
                c_p = pkg_cores[tname].detach().to(device='cpu', dtype=torch.float32)
                y_ref[:, off:off + out_w] = y_ref[:, off:off + out_w] + ((x @ v_p) @ c_p.transpose(0, 1)) @ u_p.transpose(0, 1)
            err = float((y_packed - y_ref).abs().max().item())
            if err > max_err:
                max_err = err
            if err > 1e-4 * max(1.0, float(y_ref.abs().max().item())):
                raise RuntimeError(
                    f'SGLang shared-basis contraction mismatch for {pkg}/{mod}: max_abs_err={err}'
                )
    return max_err


def _export_sglang_meta_bank_artifacts(
    *,
    domain_root: Path,
    target_dir: Path,
    u_shared: Mapping[str, Any],
    v_shared: Mapping[str, Any],
    basis_ranks: Mapping[str, int],
    cores_by_pkg: Mapping[str, Mapping[str, Any]],
    pkg_coeffs: Mapping[str, Any],
    meta_bank_sha256: str,
) -> dict[str, Any]:
    """Export SGLang FP32 `{module}.U`/`{module}.V` safetensors + per-package compact `[R, R]` C-cores."""
    from natlang_neuralese.serve.shared_basis_bca import export_sglang_shared_basis

    sglang_u, sglang_v, skipped_targets = _select_sglang_compatible_targets(u_shared, v_shared)
    sb_info: dict[str, Any] | None = None
    sb_path: Path | None = None
    sb_sha: str | None = None
    if sglang_u:
        sb_path = target_dir / META_BANK_SHARED_BASIS_FILENAME
        sb_info = export_sglang_shared_basis(
            sglang_u,
            sglang_v,
            sb_path,
            basis_id=f'meta-bank:{domain_root.name}:{meta_bank_sha256[:12]}',
        )
        sb_sha = sha256_file_hex(sb_path)

    layout = sb_info['layout'] if sb_info is not None else None
    basis_content_sha = sb_info['basis_content_sha256'] if sb_info is not None else None
    exported_cores: dict[str, dict[str, Any]] = {}
    for pkg, pkg_cores in sorted(cores_by_pkg.items()):
        pkg_dir = domain_root / 'packages' / pkg
        if not pkg_dir.is_dir():
            continue
        exported_cores[pkg] = _write_package_shared_basis_core(
            weights_dir=pkg_dir / '.natlang' / 'weights',
            package_id=pkg,
            domain=domain_root.name,
            cores=pkg_cores,
            basis_ranks=basis_ranks,
            coefficients=pkg_coeffs.get(pkg),
            meta_bank_sha256=meta_bank_sha256,
            basis_content_sha256=basis_content_sha,
            shared_basis_layout=layout,
        )

    out: dict[str, Any] = {
        'shared_basis_cores': exported_cores,
    }
    if sb_info is not None and sb_path is not None and sb_sha is not None:
        verified_err = _verify_sglang_shared_basis_roundtrip(
            sb_path=sb_path,
            layout=sb_info['layout'],
            u_shared=sglang_u,
            v_shared=sglang_v,
            exported_cores=exported_cores,
            cores_by_pkg=cores_by_pkg,
        )
        out.update({
            'shared_basis_safetensors': META_BANK_SHARED_BASIS_FILENAME,
            'shared_basis_path': str(sb_path),
            'shared_basis_sha256': sb_sha,
            'shared_basis_content_sha256': basis_content_sha,
            'shared_basis_modules': list(sb_info['modules']),
            'shared_basis_verified_max_error': round(float(verified_err), 8),
        })
    if skipped_targets:
        out['shared_basis_skipped_targets'] = skipped_targets
    return out


UNIFIED_META_BANK_SCHEMA = 'natlang.unified-meta-bank/1'
FEDERATED_HKB_FILENAME = 'all_domains_overlay.sqlite'


def build_unified_cross_domain_meta_bank(
    domains_root: Path | str,
    target_domains: Sequence[Path | str] | None = None,
    out_dir: Path | str | None = None,
    *,
    basis_rank: int = 32,
    max_components: int = 32,
) -> dict[str, Any]:
    """Extract ONE unified cross-domain SVD Meta-Bank across ALL trained packages in ALL domains and
    re-project every package's `shared_basis_core_fp32.safetensors` onto that unified basis (stamping
    its exact `basis_content_sha256`).

    Eliminates cross-domain basis/core mismatch (`U_swe @ C_data @ V_swe^T`) when a single multi-domain
    serving engine mounts packages from multiple domains under one resident `--sglang-shared-basis`.
    """
    droot = Path(domains_root).resolve()
    dom_paths = (
        [Path(d).resolve() for d in target_domains]
        if target_domains is not None
        else discover_all_domains(droot)
    )
    target_dir = Path(out_dir).resolve() if out_dir is not None else (droot / '.natlang' / 'meta-bank')

    normalized: dict[str, dict[str, tuple[Any, Any]]] = {}
    pkg_meta: dict[str, dict[str, Any]] = {}
    pkg_weights_dirs: dict[str, tuple[str, str, Path]] = {}  # composite_key -> (domain_name, pkg_id, weights_dir)
    for dom in dom_paths:
        dom_factors, dom_meta = load_domain_package_nnt_factors(dom)
        for pkg, fmap in dom_factors.items():
            ckey = f'{dom.name}/{pkg}'
            normalized[ckey] = fmap
            if pkg in dom_meta:
                pkg_meta[ckey] = {**dom_meta[pkg], 'domain': dom.name, 'package_id': pkg}
            pkg_weights_dirs[ckey] = (dom.name, pkg, dom / 'packages' / pkg / '.natlang' / 'weights')

    sorted_keys = sorted(normalized.keys())
    if len(sorted_keys) < 2:
        return {
            'built': False,
            'reason': 'fewer_than_two_packages',
            'domains': [d.name for d in dom_paths],
            'package_count': len(sorted_keys),
            'packages': sorted_keys,
        }

    common_names = sorted(set.intersection(*(set(normalized[k].keys()) for k in sorted_keys)))
    if not common_names:
        return {
            'built': False,
            'reason': 'no_common_parameters',
            'domains': [d.name for d in dom_paths],
            'package_count': len(sorted_keys),
            'packages': sorted_keys,
        }

    import torch
    from natlang_neuralese.serve.shared_basis_bca import export_sglang_shared_basis
    from natlang_neuralese.tune.gates import factor_sq_norm
    from natlang_neuralese.tune.learned.bank import orthonormalize
    from natlang_neuralese.tune.learned.meta_bank import _root

    u_shared: dict[str, torch.Tensor] = {}
    v_shared: dict[str, torch.Tensor] = {}
    basis_ranks: dict[str, int] = {}
    explained_by_layer: dict[str, float] = {}
    cores_by_key: dict[str, dict[str, torch.Tensor]] = {k: {} for k in sorted_keys}
    total_energy_all = 0.0
    captured_energy_all = 0.0

    for name in common_names:
        lefts: list[torch.Tensor] = []
        rights: list[torch.Tensor] = []
        layer_total = 0.0
        for ckey in sorted_keys:
            b_t, a_t = normalized[ckey][name]
            lefts.append(b_t @ _root(a_t @ a_t.transpose(-2, -1)))
            rights.append(a_t.transpose(-2, -1) @ _root(b_t.transpose(-2, -1) @ b_t))
            layer_total += float(factor_sq_norm(b_t, a_t))

        stacked_l = torch.cat(lefts, dim=-1)
        stacked_r = torch.cat(rights, dim=-1)
        eff_r = min(
            int(basis_rank),
            int(stacked_l.shape[-1]),
            int(stacked_l.shape[-2]),
            int(stacked_r.shape[-2]),
        )
        if eff_r < 1:
            raise ValueError(f'{name}: unable to extract positive unified shared basis rank')
        u_raw = torch.linalg.svd(stacked_l.double(), full_matrices=False)[0][..., :eff_r].float()
        v_raw = torch.linalg.svd(stacked_r.double(), full_matrices=False)[0][..., :eff_r].float()
        u_m = orthonormalize(u_raw)[0].contiguous()
        v_m = orthonormalize(v_raw)[0].contiguous()
        u_shared[name] = u_m
        v_shared[name] = v_m
        basis_ranks[name] = int(eff_r)

        layer_captured = 0.0
        for ckey in sorted_keys:
            b_t, a_t = normalized[ckey][name]
            core = (u_m.transpose(-2, -1) @ b_t) @ (a_t @ v_m)
            cores_by_key[ckey][name] = core.contiguous()
            layer_captured += float(core.pow(2).sum().item())

        total_energy_all += layer_total
        captured_energy_all += layer_captured
        ratio = layer_captured / max(layer_total, 1e-30)
        explained_by_layer[name] = round(min(1.0, max(0.0, float(ratio))), 6)

    total_explained = round(min(1.0, max(0.0, float(captured_energy_all / max(total_energy_all, 1e-30)))), 6)

    core_shapes = {name: tuple(cores_by_key[sorted_keys[0]][name].shape) for name in common_names}
    rows = [
        torch.cat([cores_by_key[ckey][name].reshape(-1) for name in common_names])
        for ckey in sorted_keys
    ]
    x_mat = torch.stack(rows, dim=0)
    _, s_vals, vh = torch.linalg.svd(x_mat.double(), full_matrices=False)
    s2 = s_vals.pow(2)
    s2_sum = float(s2.sum().item())
    comp_shares = [round(float(v), 6) for v in (s2 / max(s2_sum, 1e-30)).tolist()]
    num_components = max(1, min(int(max_components), int(len(s_vals))))

    component_cores: list[dict[str, torch.Tensor]] = []
    for k in range(num_components):
        vec = vh[k].float()
        offset = 0
        comp: dict[str, torch.Tensor] = {}
        for name in common_names:
            shape = core_shapes[name]
            numel = int(torch.Size(shape).numel())
            comp[name] = vec[offset:offset + numel].reshape(shape).contiguous()
            offset += numel
        component_cores.append(comp)

    vh_k = vh[:num_components]
    pkg_coeffs: dict[str, torch.Tensor] = {}
    for idx, ckey in enumerate(sorted_keys):
        pkg_coeffs[ckey] = (x_mat[idx].double() @ vh_k.transpose(-2, -1)).float().contiguous()
    mean_coeffs = torch.stack([pkg_coeffs[k] for k in sorted_keys], dim=0).mean(dim=0).contiguous()

    identities = [m['native_identity'] for m in pkg_meta.values() if isinstance(m.get('native_identity'), Mapping)]
    shared_identity = identities[0] if (identities and all(id_ == identities[0] for id_ in identities)) else None

    target_dir.mkdir(parents=True, exist_ok=True)
    pt_path = target_dir / META_BANK_PT_FILENAME
    pt_tmp = pt_path.with_name(f'.{pt_path.name}.{os.getpid()}.tmp')
    bank_payload: dict[str, Any] = {
        'schema': UNIFIED_META_BANK_SCHEMA,
        'domains': sorted({pkg_weights_dirs[k][0] for k in sorted_keys}),
        'packages': sorted_keys,
        'parameter_names': common_names,
        'basis_rank': int(basis_rank),
        'basis_ranks': basis_ranks,
        'num_components': int(num_components),
        'U_shared': u_shared,
        'V_shared': v_shared,
        'component_cores': component_cores,
        'component_singular_values': s_vals[:num_components].float().contiguous(),
        'package_coefficients': pkg_coeffs,
        'mean_coefficients': mean_coeffs,
        'explained_variance_ratio': explained_by_layer,
        'total_explained_variance_ratio': total_explained,
        'native_identity': shared_identity,
    }
    torch.save(bank_payload, pt_tmp)
    os.replace(pt_tmp, pt_path)
    pt_sha = sha256_file_hex(pt_path)

    sglang_u, sglang_v, skipped_targets = _select_sglang_compatible_targets(u_shared, v_shared)
    sb_info: dict[str, Any] | None = None
    sb_path: Path | None = None
    sb_sha: str | None = None
    if sglang_u:
        sb_path = target_dir / META_BANK_SHARED_BASIS_FILENAME
        sb_info = export_sglang_shared_basis(
            sglang_u,
            sglang_v,
            sb_path,
            basis_id=f'unified-meta-bank:all-domains:{pt_sha[:12]}',
        )
        sb_sha = sha256_file_hex(sb_path)

    layout = sb_info['layout'] if sb_info is not None else None
    basis_content_sha = sb_info['basis_content_sha256'] if sb_info is not None else None
    exported_cores: dict[str, dict[str, Any]] = {}
    for ckey in sorted_keys:
        dom_name, pkg_id, wdir = pkg_weights_dirs[ckey]
        exported_cores[ckey] = _write_package_shared_basis_core(
            weights_dir=wdir,
            package_id=pkg_id,
            domain=dom_name,
            cores=cores_by_key[ckey],
            basis_ranks=basis_ranks,
            coefficients=pkg_coeffs.get(ckey),
            meta_bank_sha256=pt_sha,
            basis_content_sha256=basis_content_sha,
            shared_basis_layout=layout,
        )

    sb_export: dict[str, Any] = {'shared_basis_cores': exported_cores}
    if sb_info is not None and sb_path is not None and sb_sha is not None:
        verified_err = _verify_sglang_shared_basis_roundtrip(
            sb_path=sb_path,
            layout=sb_info['layout'],
            u_shared=sglang_u,
            v_shared=sglang_v,
            exported_cores=exported_cores,
            cores_by_pkg=cores_by_key,
        )
        sb_export.update({
            'shared_basis_safetensors': META_BANK_SHARED_BASIS_FILENAME,
            'shared_basis_path': str(sb_path),
            'shared_basis_sha256': sb_sha,
            'shared_basis_content_sha256': basis_content_sha,
            'shared_basis_modules': list(sb_info['modules']),
            'shared_basis_verified_max_error': round(float(verified_err), 8),
        })
    if skipped_targets:
        sb_export['shared_basis_skipped_targets'] = skipped_targets

    manifest_payload: dict[str, Any] = {
        'schema': UNIFIED_META_BANK_SCHEMA,
        'updated_at': _utc_now_iso(),
        'domains': sorted({pkg_weights_dirs[k][0] for k in sorted_keys}),
        'package_count': len(sorted_keys),
        'packages': sorted_keys,
        'parameter_names': common_names,
        'basis_rank': int(basis_rank),
        'basis_ranks': basis_ranks,
        'num_components': int(num_components),
        'explained_variance_ratio': explained_by_layer,
        'total_explained_variance_ratio': total_explained,
        'component_variance_share': comp_shares[:num_components],
        'meta_bank_pt': META_BANK_PT_FILENAME,
        'meta_bank_sha256': pt_sha,
        **({'native_identity': shared_identity} if shared_identity is not None else {}),
        **({'source_artifacts': {k: pkg_meta[k]['artifact_id'] for k in sorted_keys if k in pkg_meta}} if pkg_meta else {}),
        **sb_export,
    }
    manifest_path = target_dir / META_BANK_MANIFEST_FILENAME
    _atomic_write_json(manifest_path, manifest_payload)
    return {
        'built': True,
        'meta_bank_path': str(pt_path),
        'manifest_path': str(manifest_path),
        **manifest_payload,
    }


def build_federated_multi_domain_hkb(
    domains_root: Path | str,
    target_domains: Sequence[Path | str] | None = None,
    out_path: Path | str | None = None,
) -> dict[str, Any]:
    """Merge/federate all per-domain `hkb_overlay.sqlite` databases into one unified
    `domains/.natlang/hkb/all_domains_overlay.sqlite`, preserving every `domain:<d>` and `pkg:<p>` scope.
    """
    import hashlib
    import sqlite3

    droot = Path(domains_root).resolve()
    dom_paths = (
        [Path(d).resolve() for d in target_domains]
        if target_domains is not None
        else discover_all_domains(droot)
    )
    dest = Path(out_path).resolve() if out_path is not None else (droot / '.natlang' / 'hkb' / FEDERATED_HKB_FILENAME)
    source_dbs: list[tuple[str, Path]] = []
    for dom in dom_paths:
        cand = dom / '.natlang' / 'hkb' / 'hkb_overlay.sqlite'
        if cand.is_file():
            source_dbs.append((dom.name, cand))
    if not source_dbs:
        return {
            'built': False,
            'reason': 'no_domain_hkb_overlays',
            'domains': [d.name for d in dom_paths],
            'out_path': str(dest),
            'total_records': 0,
            'scopes': [],
        }

    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp_db = dest.with_name(f'.{dest.name}.{os.getpid()}.tmp')
    if tmp_db.exists():
        tmp_db.unlink()

    merged_meta: dict[str, str] = {}
    key_dim_ref: int | None = None
    value_dim_ref: int | None = None
    seen_dedup: set[tuple[str, str]] = set()
    scope_counts: Counter[str] = Counter()
    domains_merged: list[str] = []
    skipped_incompatible: list[dict[str, Any]] = []
    total_records = 0

    schema_sql = """
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS records(
 id INTEGER PRIMARY KEY, scope TEXT NOT NULL, key BLOB NOT NULL, value BLOB NOT NULL,
 density REAL NOT NULL, support INTEGER NOT NULL, version INTEGER NOT NULL,
 metadata TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS records_scope ON records(scope, id);
CREATE TABLE IF NOT EXISTS relations(
 id INTEGER PRIMARY KEY, scope TEXT NOT NULL, strength REAL NOT NULL,
 support INTEGER NOT NULL, metadata TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS members(
 relation_id INTEGER REFERENCES relations(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL, record_id INTEGER REFERENCES records(id), adjustment BLOB NOT NULL,
 PRIMARY KEY(relation_id, ordinal), UNIQUE(relation_id, record_id));
CREATE INDEX IF NOT EXISTS members_record ON members(record_id, relation_id);
CREATE TABLE IF NOT EXISTS contributions(
 scope TEXT NOT NULL, source_id TEXT NOT NULL, position INTEGER NOT NULL,
 record_id INTEGER NOT NULL REFERENCES records(id) ON DELETE CASCADE,
 key BLOB NOT NULL, value BLOB NOT NULL, distance REAL NOT NULL,
 PRIMARY KEY(scope, source_id, position));
CREATE INDEX IF NOT EXISTS contributions_record ON contributions(scope,record_id);
CREATE TABLE IF NOT EXISTS record_tasks(
 record_id INTEGER NOT NULL REFERENCES records(id) ON DELETE CASCADE,
 task_id TEXT NOT NULL,
 PRIMARY KEY(record_id, task_id));
CREATE TABLE IF NOT EXISTS experience_outcomes(
 scope TEXT NOT NULL, record_id TEXT NOT NULL, injections INTEGER NOT NULL,
 lift_sum REAL NOT NULL, ema_lift REAL NOT NULL, last_reward REAL NOT NULL,
 PRIMARY KEY(scope, record_id));
CREATE TABLE IF NOT EXISTS experience_drift(
 scope TEXT NOT NULL, record_id TEXT NOT NULL, drift_step INTEGER NOT NULL,
 reproduced_step INTEGER NOT NULL, drift_norm REAL NOT NULL,
 PRIMARY KEY(scope, record_id));
CREATE TABLE IF NOT EXISTS experience_variational(
 scope TEXT NOT NULL, record_id TEXT NOT NULL, log_sigma BLOB NOT NULL,
 prior_mu BLOB, prior_log_sigma BLOB,
 PRIMARY KEY(scope, record_id));
CREATE TABLE IF NOT EXISTS experience_writer_provenance(
 scope TEXT NOT NULL, record_id TEXT NOT NULL, writer_identity TEXT NOT NULL,
 updated_at REAL NOT NULL,
 PRIMARY KEY(scope, record_id));
CREATE TABLE IF NOT EXISTS experience_views(
 scope TEXT NOT NULL, record_id TEXT NOT NULL, view_index INTEGER NOT NULL,
 task_id TEXT, text TEXT NOT NULL, lift REAL NOT NULL,
 PRIMARY KEY(scope, record_id, view_index));
CREATE TABLE IF NOT EXISTS experience_rules(
 scope TEXT NOT NULL, rule_id TEXT NOT NULL, active_record_id TEXT NOT NULL,
 revision INTEGER NOT NULL, model_identity TEXT, site_id TEXT, updated_at TEXT NOT NULL,
 PRIMARY KEY(scope, rule_id));
"""

    dst_conn = sqlite3.connect(str(tmp_db))
    try:
        dst_conn.executescript(schema_sql)
        next_rec_id = 1
        next_rel_id = 1

        for dom_name, db_path in source_dbs:
            src_conn = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
            try:
                src_meta = dict(src_conn.execute('SELECT k, v FROM meta').fetchall())
                kd = int(src_meta['key_dim']) if 'key_dim' in src_meta else None
                vd = int(src_meta['value_dim']) if 'value_dim' in src_meta else None
                if key_dim_ref is None and kd is not None and vd is not None:
                    key_dim_ref, value_dim_ref = kd, vd
                elif kd is not None and vd is not None and (kd != key_dim_ref or vd != value_dim_ref):
                    skipped_incompatible.append({
                        'domain': dom_name,
                        'path': str(db_path),
                        'reason': f'dim_mismatch:{kd}x{vd}!=ref:{key_dim_ref}x{value_dim_ref}',
                    })
                    continue

                for mk, mv in src_meta.items():
                    if mk not in merged_meta and mk not in ('database_id', 'generation'):
                        merged_meta[mk] = mv

                rec_id_map: dict[int, int] = {}
                admitted_scope_rids: set[tuple[str, str]] = set()
                cur = src_conn.execute(
                    'SELECT id, scope, key, value, density, support, version, metadata FROM records ORDER BY id'
                )
                for old_id, scope, kblob, vblob, density, support, version, meta_json in cur.fetchall():
                    try:
                        parsed_meta = json.loads(meta_json) if meta_json else {}
                    except Exception:
                        parsed_meta = {}
                    exp_meta = (
                        parsed_meta.get('natlang_experience')
                        if isinstance(parsed_meta.get('natlang_experience'), dict)
                        else parsed_meta
                    )
                    rid_key = (
                        str(
                            exp_meta.get('record_id')
                            or exp_meta.get('recordId')
                            or parsed_meta.get('record_id')
                            or parsed_meta.get('recordId')
                            or ''
                        )
                        or hashlib.sha256(bytes(kblob) + b'\0' + bytes(vblob)).hexdigest()
                    )
                    dkey = (str(scope), rid_key)
                    if dkey in seen_dedup:
                        continue
                    seen_dedup.add(dkey)
                    admitted_scope_rids.add(dkey)
                    new_id = next_rec_id
                    next_rec_id += 1
                    rec_id_map[int(old_id)] = new_id
                    dst_conn.execute(
                        'INSERT INTO records(id, scope, key, value, density, support, version, metadata) '
                        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                        (new_id, str(scope), kblob, vblob, float(density), int(support), int(version), meta_json),
                    )
                    scope_counts[str(scope)] += 1
                    total_records += 1

                # Copy relations/members/contributions whose referenced records were admitted
                rel_id_map: dict[int, int] = {}
                for old_rel_id, scope, strength, support, meta_json in src_conn.execute(
                    'SELECT id, scope, strength, support, metadata FROM relations ORDER BY id'
                ).fetchall():
                    new_rel_id = next_rel_id
                    next_rel_id += 1
                    rel_id_map[int(old_rel_id)] = new_rel_id
                    dst_conn.execute(
                        'INSERT INTO relations(id, scope, strength, support, metadata) VALUES (?, ?, ?, ?, ?)',
                        (new_rel_id, str(scope), float(strength), int(support), meta_json),
                    )
                for old_rel_id, ordinal, old_rec_id, adj in src_conn.execute(
                    'SELECT relation_id, ordinal, record_id, adjustment FROM members ORDER BY relation_id, ordinal'
                ).fetchall():
                    if int(old_rel_id) in rel_id_map and int(old_rec_id) in rec_id_map:
                        dst_conn.execute(
                            'INSERT OR IGNORE INTO members(relation_id, ordinal, record_id, adjustment) '
                            'VALUES (?, ?, ?, ?)',
                            (rel_id_map[int(old_rel_id)], int(ordinal), rec_id_map[int(old_rec_id)], adj),
                        )
                for scope, source_id, pos, old_rec_id, kblob, vblob, dist in src_conn.execute(
                    'SELECT scope, source_id, position, record_id, key, value, distance FROM contributions'
                ).fetchall():
                    if int(old_rec_id) in rec_id_map:
                        dst_conn.execute(
                            'INSERT OR IGNORE INTO contributions(scope, source_id, position, record_id, key, value, distance) '
                            'VALUES (?, ?, ?, ?, ?, ?, ?)',
                            (str(scope), str(source_id), int(pos), rec_id_map[int(old_rec_id)], kblob, vblob, float(dist)),
                        )

                src_tables = {
                    str(r[0])
                    for r in src_conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
                }

                def _remap_experience_rid(sc: str, raw_rid: Any) -> str | None:
                    rid_s = str(raw_rid)
                    if (sc, rid_s) in admitted_scope_rids:
                        return rid_s
                    if isinstance(raw_rid, int) and int(raw_rid) in rec_id_map:
                        return str(rec_id_map[int(raw_rid)])
                    if rid_s.isdigit() and int(rid_s) in rec_id_map:
                        return str(rec_id_map[int(rid_s)])
                    return None

                if 'record_tasks' in src_tables:
                    for old_rec_id, task_id in src_conn.execute(
                        'SELECT record_id, task_id FROM record_tasks'
                    ).fetchall():
                        if int(old_rec_id) in rec_id_map:
                            dst_conn.execute(
                                'INSERT OR IGNORE INTO record_tasks(record_id, task_id) VALUES (?, ?)',
                                (rec_id_map[int(old_rec_id)], str(task_id)),
                            )

                if 'experience_variational' in src_tables:
                    for sc, rid, log_sigma, prior_mu, prior_log_sigma in src_conn.execute(
                        'SELECT scope, record_id, log_sigma, prior_mu, prior_log_sigma FROM experience_variational'
                    ).fetchall():
                        mapped = _remap_experience_rid(str(sc), rid)
                        if mapped is not None:
                            dst_conn.execute(
                                'INSERT OR IGNORE INTO experience_variational '
                                '(scope, record_id, log_sigma, prior_mu, prior_log_sigma) VALUES (?, ?, ?, ?, ?)',
                                (str(sc), mapped, log_sigma, prior_mu, prior_log_sigma),
                            )

                if 'experience_writer_provenance' in src_tables:
                    for sc, rid, wid, updated_at in src_conn.execute(
                        'SELECT scope, record_id, writer_identity, updated_at FROM experience_writer_provenance'
                    ).fetchall():
                        mapped = _remap_experience_rid(str(sc), rid)
                        if mapped is not None:
                            dst_conn.execute(
                                'INSERT OR IGNORE INTO experience_writer_provenance '
                                '(scope, record_id, writer_identity, updated_at) VALUES (?, ?, ?, ?)',
                                (str(sc), mapped, str(wid), float(updated_at)),
                            )

                if 'experience_outcomes' in src_tables:
                    for sc, rid, injections, lift_sum, ema_lift, last_reward in src_conn.execute(
                        'SELECT scope, record_id, injections, lift_sum, ema_lift, last_reward FROM experience_outcomes'
                    ).fetchall():
                        mapped = _remap_experience_rid(str(sc), rid)
                        if mapped is not None:
                            dst_conn.execute(
                                'INSERT OR IGNORE INTO experience_outcomes '
                                '(scope, record_id, injections, lift_sum, ema_lift, last_reward) VALUES (?, ?, ?, ?, ?, ?)',
                                (str(sc), mapped, int(injections), float(lift_sum), float(ema_lift), float(last_reward)),
                            )

                if 'experience_drift' in src_tables:
                    for sc, rid, drift_step, reproduced_step, drift_norm in src_conn.execute(
                        'SELECT scope, record_id, drift_step, reproduced_step, drift_norm FROM experience_drift'
                    ).fetchall():
                        mapped = _remap_experience_rid(str(sc), rid)
                        if mapped is not None:
                            dst_conn.execute(
                                'INSERT OR IGNORE INTO experience_drift '
                                '(scope, record_id, drift_step, reproduced_step, drift_norm) VALUES (?, ?, ?, ?, ?)',
                                (str(sc), mapped, int(drift_step), int(reproduced_step), float(drift_norm)),
                            )

                if 'experience_views' in src_tables:
                    for sc, rid, view_idx, task_id, text, lift in src_conn.execute(
                        'SELECT scope, record_id, view_index, task_id, text, lift FROM experience_views'
                    ).fetchall():
                        mapped = _remap_experience_rid(str(sc), rid)
                        if mapped is not None:
                            dst_conn.execute(
                                'INSERT OR IGNORE INTO experience_views '
                                '(scope, record_id, view_index, task_id, text, lift) VALUES (?, ?, ?, ?, ?, ?)',
                                (str(sc), mapped, int(view_idx), task_id, str(text), float(lift)),
                            )

                if 'experience_rules' in src_tables:
                    for sc, rule_id, active_rid, rev, model_id, site_id, updated_at in src_conn.execute(
                        'SELECT scope, rule_id, active_record_id, revision, model_identity, site_id, updated_at '
                        'FROM experience_rules'
                    ).fetchall():
                        mapped = _remap_experience_rid(str(sc), active_rid)
                        if mapped is not None:
                            dst_conn.execute(
                                'INSERT OR IGNORE INTO experience_rules '
                                '(scope, rule_id, active_record_id, revision, model_identity, site_id, updated_at) '
                                'VALUES (?, ?, ?, ?, ?, ?, ?)',
                                (str(sc), str(rule_id), mapped, int(rev), model_id, site_id, str(updated_at)),
                            )
                domains_merged.append(dom_name)
            finally:
                src_conn.close()

        merged_meta['database_id'] = hashlib.sha256(
            f'federated-hkb:{",".join(sorted(domains_merged))}:{total_records}'.encode('utf-8')
        ).hexdigest()[:16]
        merged_meta['generation'] = '1'
        merged_meta['federated_domains'] = json.dumps(sorted(domains_merged))
        if key_dim_ref is not None:
            merged_meta['key_dim'] = str(key_dim_ref)
        if value_dim_ref is not None:
            merged_meta['value_dim'] = str(value_dim_ref)
        for mk, mv in sorted(merged_meta.items()):
            dst_conn.execute('INSERT OR REPLACE INTO meta(k, v) VALUES (?, ?)', (str(mk), str(mv)))
        dst_conn.commit()
    finally:
        dst_conn.close()

    os.replace(tmp_db, dest)
    return {
        'built': True,
        'out_path': str(dest),
        'sha256': sha256_file_hex(dest),
        'domains_merged': sorted(domains_merged),
        'skipped_incompatible': skipped_incompatible,
        'total_records': total_records,
        'scope_counts': dict(sorted(scope_counts.items())),
        'scopes': sorted(scope_counts.keys()),
        'key_dim': key_dim_ref,
        'value_dim': value_dim_ref,
    }


def fit_low_dof_package_from_meta_bank(
    meta_bank_path: Path | str,
    *,
    package_id: str,
    target_factors: Mapping[str, Any] | None = None,
    package_weights: Mapping[str, float] | None = None,
    dof: int | None = None,
    projection_mode: str = 'components',
    weights_out: Path | str | None = None,
    domain: str | None = None,
    base_native_identity: Mapping[str, Any] | None = None,
    trained_episode_count: int = 0,
) -> dict[str, Any]:
    """Initialize or project a low-data package into the shared low-DOF meta-bank subspace (8-32 scalar DOF).

    - When ``target_factors`` is provided, projects the package's LoRA factors onto the shared SVD basis
      ``(U_shared, V_shared)`` and its top ``dof`` principal components (or direct shared-basis core when
      ``projection_mode='basis'``), returning denoised reconstructed LoRA factors ``(B_rec, A_rec)`` and
      exact explained variance ratios.
    - When ``target_factors`` is omitted, constructs a warm-start prior from ``package_weights`` (or the
      domain mean coefficients) in the low-DOF meta-bank subspace so low-data packages (<10 episodes) can
      start adapted immediately instead of waiting for full-rank training.
    - When ``weights_out`` is given, seals the reconstructed factors into a servable ``natlang.adapters/v1``
      + ``.nnt`` release.
    """
    import torch
    from natlang_neuralese.tune.gates import factor_sq_norm

    p = Path(meta_bank_path).resolve()
    pt_path = (p / META_BANK_PT_FILENAME) if p.is_dir() else p
    if not pt_path.is_file():
        raise FileNotFoundError(f'Domain meta-bank checkpoint not found at {pt_path}')
    bank = torch.load(str(pt_path), map_location='cpu', weights_only=True)
    if not isinstance(bank, Mapping) or bank.get('schema') != META_BANK_SCHEMA:
        raise ValueError(f'{pt_path}: not a valid {META_BANK_SCHEMA} artifact')

    param_names: list[str] = list(bank['parameter_names'])
    u_shared: Mapping[str, torch.Tensor] = bank['U_shared']
    v_shared: Mapping[str, torch.Tensor] = bank['V_shared']
    component_cores: list[Mapping[str, torch.Tensor]] = list(bank['component_cores'])
    num_comp_avail = len(component_cores)
    k_use = max(1, min(num_comp_avail, int(dof))) if dof is not None else num_comp_avail

    basis_explained: float | None = None
    subspace_explained: float | None = None
    reconstructed_cores: dict[str, torch.Tensor] = {}

    if target_factors is not None:
        norm_target = _normalize_package_factor_map(target_factors)
        target_cores: dict[str, torch.Tensor] = {}
        total_energy = 0.0
        basis_energy = 0.0
        for name in param_names:
            if name not in norm_target:
                raise ValueError(f'target_factors missing parameter {name!r} required by meta-bank')
            b_t, a_t = norm_target[name]
            u_m, v_m = u_shared[name].float(), v_shared[name].float()
            core = (u_m.transpose(-2, -1) @ b_t) @ (a_t @ v_m)
            target_cores[name] = core
            total_energy += float(factor_sq_norm(b_t, a_t))
            basis_energy += float(core.pow(2).sum().item())

        coeffs_list: list[float] = []
        for k in range(k_use):
            dot = sum(
                float((target_cores[name] * component_cores[k][name].float()).sum().item())
                for name in param_names
            )
            coeffs_list.append(dot)
        coeffs = torch.tensor(coeffs_list, dtype=torch.float32)

        if projection_mode == 'basis':
            for name in param_names:
                c_m = target_cores[name]
                if dof is not None and int(dof) < min(c_m.shape[-2], c_m.shape[-1]):
                    u_c, s_c, vh_c = torch.linalg.svd(c_m.float(), full_matrices=False)
                    r_keep = max(1, int(dof))
                    c_m = (u_c[..., :r_keep] * s_c[..., None, :r_keep]) @ vh_c[..., :r_keep, :]
                reconstructed_cores[name] = c_m.contiguous()
        elif projection_mode == 'components':
            for name in param_names:
                acc = torch.zeros_like(target_cores[name])
                for k in range(k_use):
                    acc = acc + coeffs[k] * component_cores[k][name].float()
                reconstructed_cores[name] = acc.contiguous()
        else:
            raise ValueError(f'Unsupported projection_mode {projection_mode!r}; expected components or basis')

        subspace_energy = sum(float(reconstructed_cores[n].pow(2).sum().item()) for n in param_names)
        basis_explained = round(min(1.0, max(0.0, basis_energy / max(total_energy, 1e-30))), 6)
        subspace_explained = round(min(1.0, max(0.0, subspace_energy / max(total_energy, 1e-30))), 6)
    else:
        pkg_coeffs_map: Mapping[str, torch.Tensor] = bank['package_coefficients']
        if package_weights:
            weighted = torch.zeros(k_use, dtype=torch.float32)
            weight_sum = 0.0
            for src_pkg, w in package_weights.items():
                if src_pkg in pkg_coeffs_map and float(w) != 0.0:
                    weighted = weighted + float(w) * pkg_coeffs_map[src_pkg][:k_use].float()
                    weight_sum += abs(float(w))
            coeffs = (weighted / weight_sum) if weight_sum > 0 else bank['mean_coefficients'][:k_use].float()
        else:
            coeffs = bank['mean_coefficients'][:k_use].float()
        for name in param_names:
            acc = torch.zeros_like(component_cores[0][name].float())
            for k in range(k_use):
                acc = acc + coeffs[k] * component_cores[k][name].float()
            reconstructed_cores[name] = acc.contiguous()

    # Factor each reconstructed core `U_m C_m V_m^T` back into exact `(B_rec, A_rec)` LoRA factors.
    reconstructed_factors: dict[str, tuple[torch.Tensor, torch.Tensor]] = {}
    lora_tensors: dict[str, torch.Tensor] = {}
    max_rank = 1
    for name in param_names:
        u_m = u_shared[name].float()
        v_m = v_shared[name].float()
        c_m = reconstructed_cores[name].float()
        u_c, s_c, vh_c = torch.linalg.svd(c_m, full_matrices=False)
        root_s = s_c.clamp_min(0.0).sqrt()
        b_rec = ((u_m @ u_c) * root_s[..., None, :]).contiguous()
        a_rec = (root_s[..., :, None] * (vh_c @ v_m.transpose(-2, -1))).contiguous()
        reconstructed_factors[name] = (b_rec, a_rec)
        lora_tensors[f'lora_A.{name}'] = a_rec
        lora_tensors[f'lora_B.{name}'] = b_rec
        max_rank = max(max_rank, int(a_rec.shape[-2]))

    release_info: dict[str, Any] | None = None
    core_export_info: dict[str, Any] | None = None
    if weights_out is not None:
        identity = base_native_identity or bank.get('native_identity')
        if identity is None:
            raise ValueError('weights_out requires base_native_identity or a meta-bank with native_identity')
        with tempfile.TemporaryDirectory(prefix='natlang-meta-bank-fit-') as tmp_dir:
            tmp_factors_dir = Path(tmp_dir)
            torch.save({'tensors': lora_tensors}, tmp_factors_dir / 'lora_factors.pt')
            release_info = export_lora_factors_to_weight_release(
                factors_dir=tmp_factors_dir,
                weights_dir=Path(weights_out),
                package_id=package_id,
                domain=domain or bank.get('domain'),
                base_native_identity=identity,
                lora_rank=max_rank,
                lora_alpha=float(max_rank),
                trained_episode_count=int(trained_episode_count),
                extra_sleep_state={
                    'source': 'meta_bank_low_dof',
                    'meta_bank_path': str(pt_path),
                    'meta_bank_dof': int(k_use),
                    'meta_bank_coefficients': [round(float(x), 6) for x in coeffs.tolist()],
                },
            )
        sb_layout = None
        sb_content_sha = None
        sibling_sb = pt_path.parent / META_BANK_SHARED_BASIS_FILENAME
        if sibling_sb.is_file():
            try:
                from natlang_neuralese.serve.shared_basis_bca import read_sglang_shared_basis_metadata

                sb_meta = read_sglang_shared_basis_metadata(sibling_sb)
                sb_layout = sb_meta.get('layout')
                sb_content_sha = sb_meta.get('basis_content_sha256')
            except Exception:
                sb_layout = None
        core_export_info = _write_package_shared_basis_core(
            weights_dir=Path(weights_out),
            package_id=package_id,
            domain=str(domain or bank.get('domain') or ''),
            cores=reconstructed_cores,
            basis_ranks=bank.get('basis_ranks') or {n: int(reconstructed_cores[n].shape[-1]) for n in param_names},
            coefficients=coeffs,
            meta_bank_sha256=sha256_file_hex(pt_path),
            basis_content_sha256=sb_content_sha,
            shared_basis_layout=sb_layout,
        )

    return {
        'package_id': str(package_id),
        'domain': domain or bank.get('domain'),
        'meta_bank_path': str(pt_path),
        'projection_mode': projection_mode,
        'dof': int(k_use),
        'coefficients': [float(x) for x in coeffs.tolist()],
        'factors': reconstructed_factors,
        'lora_tensors': lora_tensors,
        'basis_explained_variance': basis_explained,
        'subspace_explained_variance': subspace_explained,
        'release': release_info,
        'shared_basis_core': core_export_info,
    }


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

    local_only = Path(base_model).exists()
    tok = AutoTokenizer.from_pretrained(
        base_model,
        local_files_only=local_only,
        trust_remote_code=True,
    )
    vocab_size = max(int(getattr(tok, 'vocab_size', 0) or 0), len(tok))
    episodes: list[dict[str, Any]] = []
    for idx, rec in enumerate(_iter_jsonl(dataset_path)):
        model_id = str(rec.get('model_id') or '').lower()
        is_lfm3 = 'lfm3' in model_id
        rows = _episode_rows_from_rollout(
            rec,
            tok,
            vocab_size,
            allow_exact_ids=is_lfm3,
            max_seq_len=max_len,
        )
        if not rows:
            continue
        task_id = str(rec.get('task_id') or rec.get('episode_id') or f'ep_{idx}')
        round_name = str(
            rec.get('round')
            or (Path(str(rec['run_dir'])).name if rec.get('run_dir') else '')
            or rec.get('package_id')
            or 'sleep'
        )
        episodes.append({
            'task_id': task_id,
            'round': round_name,
            'rows': rows,
        })
    chains = build_chains(episodes, max_len=max_len) if episodes else []
    chains_out.parent.mkdir(parents=True, exist_ok=True)
    tmp_out = chains_out.with_suffix('.pkl.tmp')
    with tmp_out.open('wb') as fh:
        pickle.dump(
            {'chains': chains, 'vocab_size': vocab_size, 'source': str(dataset_path)},
            fh,
            protocol=pickle.HIGHEST_PROTOCOL,
        )
    os.replace(tmp_out, chains_out)
    return {'episodes_tokenized': len(episodes), 'chains': len(chains)}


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
                    'mounted_packages': list(ep.get('mounted_packages') or ()),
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
            opsd_path = _first_existing_jsonl(opsd_candidates)

            exec_candidates = [
                rdir / 'converted' / 'executor_rollouts.jsonl',
                rdir / 'exports' / 'executor_trajectories.jsonl',
                rdir / 'executor_rollouts.jsonl',
                rdir / 'executor_trajectories.jsonl',
            ]
            exec_path = _first_existing_jsonl(exec_candidates)
            if exec_path is not None:
                with _open_jsonl_text(exec_path) as fh:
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


def _has_fresh_weights(
    weights_dir: Path,
    manifest: Mapping[str, Any] | None = None,
    *,
    sleep_state: Mapping[str, Any] | None = None,
    result: Mapping[str, Any] | None = None,
) -> tuple[bool, int]:
    """Return `(has_weights_artifact, trained_episode_count)` for a package weights directory.

    Checks BOTH the servable `natlang.adapters/v1` `manifest.json` / `natlang.tune.build-result/1`
    `result.json` + `artifacts/<nnt1_id>.nnt` release files AND Sleep Compiler's separate
    `sleep_state.json` bookkeeping (with legacy raw adapter filename fallback).
    """
    if not weights_dir.is_dir():
        return False, 0

    def _artifact_file_exists(aid: Any) -> bool:
        return isinstance(aid, str) and bool(aid.strip()) and (weights_dir / 'artifacts' / f'{aid}.nnt').is_file()

    adapter_exists = False
    # 1. Preferred: servable `.nnt` release referenced by `manifest.json` (`natlang.adapters/v1`) or `result.json`.
    for doc in (manifest, result):
        if not isinstance(doc, Mapping):
            continue
        arts = doc.get('artifacts')
        if isinstance(arts, list) and any(isinstance(a, Mapping) and _artifact_file_exists(a.get('artifact')) for a in arts):
            adapter_exists = True
            break
    if not adapter_exists and isinstance(sleep_state, Mapping):
        if _artifact_file_exists(sleep_state.get('artifact_id')) and (
            (weights_dir / 'manifest.json').is_file() or (weights_dir / 'result.json').is_file()
        ):
            adapter_exists = True
    # 2. Legacy explicit `adapter_path` or raw weight file fallback.
    if not adapter_exists:
        for doc in (sleep_state, manifest):
            if isinstance(doc, Mapping):
                explicit = doc.get('adapter_path')
                if isinstance(explicit, str) and explicit.strip():
                    ap = (weights_dir / explicit).resolve() if not Path(explicit).is_absolute() else Path(explicit)
                    if ap.exists():
                        adapter_exists = True
                        break
    if not adapter_exists:
        for fname in ADAPTER_ARTIFACT_FILENAMES:
            if (weights_dir / fname).is_file() or (weights_dir / 'adapter' / fname).is_file():
                adapter_exists = True
                break
    if not adapter_exists:
        return False, 0

    # Resolve trained_episode_count from sleep_state.json first, then release receipts, then legacy manifest.
    candidates: list[Any] = []
    if isinstance(sleep_state, Mapping):
        candidates.append(sleep_state.get('trained_episode_count'))
        if sleep_state.get('status') == 'trained':
            candidates.append(sleep_state.get('episode_count'))
    if isinstance(manifest, Mapping):
        if isinstance(manifest.get('receipts'), Mapping):
            candidates.append(manifest['receipts'].get('trained_episode_count'))
        candidates.append(manifest.get('trained_episode_count'))
        if manifest.get('status') == 'trained':
            candidates.append(manifest.get('episode_count'))
    if isinstance(result, Mapping) and isinstance(result.get('receipt'), Mapping):
        candidates.append(result['receipt'].get('trained_episode_count'))

    for val in candidates:
        if isinstance(val, (int, float)) and not isinstance(val, bool) and val >= 0:
            return True, int(val)
    return True, 0


def _resolve_tinker_topk_config(
    *,
    enabled: bool,
    sampler_override: str | None = None,
    key_file: str | Path | None = None,
    has_custom_scorer: bool = False,
) -> dict[str, Any]:
    """Resolve whether Tinker top-K distillation pre-scoring is active for this sleep pass."""
    from score_decision_teacher import TINKER_FREE_MODEL, load_tinker_api_key

    if not enabled:
        return {'enabled': False, 'reason': 'opted_out', 'sampler': None}
    sampler = (
        str(sampler_override).strip()
        if sampler_override and str(sampler_override).strip()
        else (os.environ.get('NATLANG_TINKER_TOPK_SAMPLER', '').strip() or TINKER_FREE_MODEL)
    )
    if has_custom_scorer:
        return {'enabled': True, 'reason': 'custom_scorer', 'sampler': sampler}
    try:
        key = load_tinker_api_key(key_file)
    except FileNotFoundError:
        key = ''
    if not key:
        print(
            json.dumps({
                'event': 'sleep_tinker_topk_skipped',
                'reason': 'no_tinker_api_key',
                'hint': 'Set TINKER_API_KEY or create ~/.config/natlang/tinker_api_key to enable Tinker top-K distillation.',
            }),
            file=sys.stderr,
            flush=True,
        )
        return {'enabled': False, 'reason': 'no_tinker_api_key', 'sampler': None}
    return {'enabled': True, 'reason': 'enabled', 'sampler': sampler}


def _prescore_package_tinker_topk(
    *,
    dataset_path: Path,
    sidecar_out: Path,
    base_model: str,
    sampler: str,
    k: int = 16,
    key_file: str | Path | None = None,
) -> dict[str, Any]:
    """Pre-score a package dataset with Tinker top-K prompt logprobs aligned to ``base_model``."""
    from natlang_neuralese.distill.tinker_topk import clamp_topk
    import score_tinker_topk_distill as stkd

    is_tinker_uri = str(sampler).startswith('tinker://')
    return stkd.score_jsonl_to_sidecar(
        in_paths=[dataset_path],
        student_model=str(base_model),
        out_sidecar=sidecar_out,
        sampler_path=str(sampler) if is_tinker_uri else None,
        base_model=str(sampler),
        key_file=key_file,
        k=clamp_topk(k),
    )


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
    scratch_dir: Path | None = None,
    priority: str = 'low',
    topk_sidecar: Path | None = None,
    topk_kl_weight: float | None = None,
) -> list[str]:
    unit_suffix = dataset_sha256[:8]
    safe_pkg = ''.join(ch if (ch.isalnum() or ch == '-') else '-' for ch in pkg.lower()).strip('-') or 'pkg'
    work_root = scratch_dir or weights_dir
    adapter_out = work_root / 'adapter'
    factors_out = work_root / 'factors'
    chains_path = work_root / 'chains_train.pkl'
    # Size exp0_sft activation budget strictly inside the ledger budget (default GB10 56 GiB
    # overflows a 42 GiB ledger unit and triggers SIGTERM), and skip compiler_joint during
    # --factors-only package LoRA builds since bottleneck weights are discarded anyway (~4x faster).
    activation_gb = round(max(8.0, min(28.0, float(budget_gb) * 0.50)), 1)
    # Scope the ledger family by the bounded activation recipe so historical unbounded-memory peaks
    # do not poison admission after tightening --activation-gb / --no-compiler-joint.
    unit_name = f'sleep-lora-a{int(round(activation_gb))}g-{safe_pkg}-{unit_suffix}-{uuid.uuid4().hex[:6]}'
    py_path = ':'.join([
        str(REPO_ROOT / 'training' / 'neuralese'),
        str(REPO_ROOT),
        str(REPO_ROOT / 'scripts'),
        str(REPO_ROOT / 'scripts' / 'neuralese_data'),
    ])
    cmd: list[str] = [
        python_bin,
        str(REPO_ROOT / 'scripts' / 'memory_ledger.py'),
        'run',
        '--no-resumable',
        '--priority',
        str(priority),
        '--unit',
        unit_name,
        '--budget-gb',
        str(budget_gb),
        '--wait-exit',
        '--env',
        f'NATLANG_REPO={REPO_ROOT}',
        '--env',
        f'PYTHONPATH={py_path}',
        '--env',
        'OMP_NUM_THREADS=1',
        '--env',
        'MKL_NUM_THREADS=1',
        '--env',
        'HF_HUB_OFFLINE=1',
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
        '--no-compiler-joint',
        '--activation-gb',
        str(activation_gb),
        '--lora-rank',
        str(lora_rank),
        '--lora-alpha',
        str(lora_rank),
        '--out-dir',
        str(adapter_out),
        '--export-factors-dir',
        str(factors_out),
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
    if topk_sidecar is not None:
        cmd.extend(['--tinker-topk-sidecar', str(topk_sidecar)])
        if topk_kl_weight is not None:
            cmd.extend(['--tinker-topk-kl-weight', str(float(topk_kl_weight))])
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


def _package_lexical_tokens(domain_root: Path, pkg: str, episodes: Sequence[Mapping[str, Any]]) -> set[str]:
    tokens: set[str] = set()
    pkg_dir = domain_root / 'packages' / pkg
    parts: list[str] = [pkg.replace('-', ' ').replace('_', ' ')]
    manifest = _read_json_if_exists(pkg_dir / 'natlang.json')
    if isinstance(manifest, Mapping):
        for field in ('name', 'description'):
            if isinstance(manifest.get(field), str):
                parts.append(str(manifest[field]))
        dp = manifest.get('domainPackage')
        if isinstance(dp, Mapping):
            for field in ('provides',):
                vals = dp.get(field)
                if isinstance(vals, list):
                    parts.extend(str(v) for v in vals if v)
            matches = dp.get('matches')
            if isinstance(matches, Mapping):
                for field in ('tags', 'files'):
                    vals = matches.get(field)
                    if isinstance(vals, list):
                        parts.extend(str(v) for v in vals if v)
    skill_path = pkg_dir / 'SKILL.md'
    if skill_path.is_file():
        try:
            parts.append(skill_path.read_text(encoding='utf-8')[:2000])
        except OSError:
            pass
    for ep in episodes:
        for cap in ep.get('exercised_capabilities') or ():
            parts.append(str(cap))
    for chunk in parts:
        for tok in re.findall(r'[a-z0-9]{2,}', chunk.lower()):
            tokens.add(tok)
    return tokens


def _compute_low_dof_package_fit_inputs(
    *,
    domain_root: Path,
    pkg: str,
    episodes: Sequence[Mapping[str, Any]],
    by_pkg: Mapping[str, Sequence[Mapping[str, Any]]],
    meta_bank_pt: Path,
) -> dict[str, Any]:
    """Compute package-specific targets/weights for low-data (`2..9` episodes) meta-bank fitting.

    Prefers existing raw package LoRA factors when present; otherwise computes empirical affinity weights
    over trained meta-bank packages from co-mounted episodes, shared tasks/source-groups, and package
    manifest/capability lexical similarity instead of stamping identical `mean_coefficients`.
    """
    import torch

    weights_dir = domain_root / 'packages' / pkg / '.natlang' / 'weights'
    for candidate_path in (
        weights_dir / 'factors' / 'lora_factors.pt',
        weights_dir / 'adapter' / 'adapter_model.safetensors',
        weights_dir / 'adapter_model.safetensors',
    ):
        if candidate_path.is_file():
            try:
                if candidate_path.suffix == '.safetensors':
                    from safetensors.torch import load_file as load_sf

                    loaded = load_sf(str(candidate_path))
                else:
                    loaded = torch.load(str(candidate_path), map_location='cpu', weights_only=True)
                if isinstance(loaded, Mapping) and loaded:
                    return {'target_factors': loaded, 'fit_mode': 'target_factors'}
            except Exception:
                pass

    bank = torch.load(str(meta_bank_pt), map_location='cpu', weights_only=True)
    pkg_coeffs_map = bank.get('package_coefficients') if isinstance(bank, Mapping) else None
    if not isinstance(pkg_coeffs_map, Mapping) or not pkg_coeffs_map:
        return {'fit_mode': 'mean_prior'}

    bank_pkgs = [str(p) for p in pkg_coeffs_map.keys() if str(p) != pkg]
    if not bank_pkgs:
        return {'fit_mode': 'mean_prior'}

    n_eps = max(1, len(episodes))
    pkg_tasks = {str(ep.get('task_id') or '') for ep in episodes if ep.get('task_id')}
    pkg_groups = {str(ep.get('source_group') or '') for ep in episodes if ep.get('source_group')}
    pkg_tokens = _package_lexical_tokens(domain_root, pkg, episodes)

    co_counts: Counter[str] = Counter()
    for ep in episodes:
        for other in ep.get('mounted_packages') or ():
            if other != pkg and other in pkg_coeffs_map:
                co_counts[str(other)] += 1

    raw_weights: dict[str, float] = {}
    for src_pkg in bank_pkgs:
        score = 0.0
        # 1. Direct co-mounted episode evidence (strongest signal).
        if co_counts.get(src_pkg, 0) > 0:
            score += 2.0 * (co_counts[src_pkg] / n_eps)
        # 2. Shared task / source_group overlap with the trained package's verified episodes.
        src_eps = by_pkg.get(src_pkg, ())
        if src_eps:
            src_tasks = {str(ep.get('task_id') or '') for ep in src_eps if ep.get('task_id')}
            src_groups = {str(ep.get('source_group') or '') for ep in src_eps if ep.get('source_group')}
            if pkg_tasks and src_tasks:
                score += 1.5 * (len(pkg_tasks & src_tasks) / max(1, len(pkg_tasks | src_tasks)))
            if pkg_groups and src_groups:
                score += 1.0 * (len(pkg_groups & src_groups) / max(1, len(pkg_groups | src_groups)))
        # 3. Manifest/SKILL.md/capability lexical similarity.
        src_tokens = _package_lexical_tokens(domain_root, src_pkg, src_eps)
        if pkg_tokens and src_tokens:
            score += 1.0 * (len(pkg_tokens & src_tokens) / max(1, len(pkg_tokens | src_tokens)))
        if score > 0.0:
            raw_weights[src_pkg] = round(score, 6)

    if not raw_weights:
        return {'fit_mode': 'mean_prior'}

    # Light shrinkage toward uniform across meta-bank packages to avoid overfitting 2-3 episodes.
    shrink = 0.05 / len(bank_pkgs)
    combined = {src_pkg: round(raw_weights.get(src_pkg, 0.0) + shrink, 6) for src_pkg in bank_pkgs}
    return {'package_weights': combined, 'fit_mode': 'episode_affinity_weights'}


def run_sleep_compile(
    *,
    domain_root: Path,
    run_dirs: Sequence[Path],
    manifest_paths: Sequence[str] = (),
    exclusion_paths: Sequence[Path] = (),
    min_package_episodes: int = 10,
    growth_threshold: int = 10,
    lora_rank: int = 32,
    train_adapters: bool | None = None,
    dry_run_train: bool = False,
    refresh_hkb: bool = True,
    hkb_test_trigram_encoder: bool = False,
    hkb_pplx_revision: str | None = None,
    hkb_warmstart_dir: Path | None = None,
    hkb_writer_checkpoint: Path | None = None,
    hkb_encoder_device: str = 'auto',
    run_consolidate: bool = True,
    build_meta_bank: bool = True,
    meta_bank_rank: int = 32,
    base_model: str | None = None,
    checkpoint: str | None = None,
    base_native_identity: Mapping[str, Any] | None = None,
    base_identity_json: Path | None = None,
    work_dir: Path | None = None,
    train_budget_gb: float = 48.0,
    train_priority: str = 'low',
    tinker_topk_distill: bool = True,
    tinker_topk_sampler: str | None = None,
    tinker_topk_k: int = 16,
    tinker_topk_kl_weight: float = 0.7,
    tinker_topk_key_file: str | Path | None = None,
    tinker_topk_scorer: Any | None = None,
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
    effective_train_adapters = (
        bool(base_model and checkpoint) if train_adapters is None else bool(train_adapters)
    )

    domain_name = domain_root.name
    py_exe = python_bin or sys.executable
    node_exe = node_bin or shutil.which('node') or 'node'
    topk_cfg = _resolve_tinker_topk_config(
        enabled=bool(tinker_topk_distill),
        sampler_override=tinker_topk_sampler,
        key_file=tinker_topk_key_file,
        has_custom_scorer=(tinker_topk_scorer is not None),
    )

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

        # 3. Identify packages ready for LoRA / soft-prompt weight build & write datasets + sleep_state.json
        packages_ready_for_lora: list[dict[str, Any]] = []
        package_summaries: dict[str, dict[str, Any]] = {}
        target_ckpt_path: str | None = (
            str(Path(checkpoint).expanduser().resolve()) if checkpoint else None
        )
        target_ckpt_sha256: str | None = None
        if target_ckpt_path:
            ckpt_p = Path(target_ckpt_path)
            sha_sidecar = ckpt_p.parent / 'checkpoint.sha256'
            if sha_sidecar.is_file():
                cand_sha = sha_sidecar.read_text(encoding='utf-8').strip().split()[0]
                if len(cand_sha) == 64:
                    target_ckpt_sha256 = cand_sha
            if target_ckpt_sha256 is None and ckpt_p.is_file():
                target_ckpt_sha256 = sha256_file_hex(ckpt_p)

        for pkg in valid_packages:
            episodes = by_pkg.get(pkg, [])
            verified_count = len(episodes)
            pass_count = sum(1 for e in episodes if e['episode_kind'] == 'verified_pass')
            repair_count = sum(1 for e in episodes if e['episode_kind'] == 'opsd_repair')
            pkg_dir = domain_root / 'packages' / pkg
            weights_dir = pkg_dir / '.natlang' / 'weights'
            manifest_path = weights_dir / 'manifest.json'
            result_path = weights_dir / 'result.json'
            sleep_state_path = weights_dir / SLEEP_STATE_FILENAME
            prev_manifest = _read_json_if_exists(manifest_path)
            prev_result = _read_json_if_exists(result_path)
            prev_sleep_state = _read_json_if_exists(sleep_state_path)

            has_weights, prev_trained_count = _has_fresh_weights(
                weights_dir,
                prev_manifest,
                sleep_state=prev_sleep_state,
                result=prev_result,
            )
            prev_ckpt_sha = (prev_sleep_state or {}).get('trained_checkpoint_sha256')
            prev_ckpt_path = (prev_sleep_state or {}).get('trained_checkpoint_path')
            checkpoint_changed = bool(
                effective_train_adapters
                and has_weights
                and target_ckpt_path
                and (
                    (target_ckpt_sha256 and prev_ckpt_sha != target_ckpt_sha256)
                    or (not target_ckpt_sha256 and prev_ckpt_path != target_ckpt_path)
                )
            )
            episode_growth = verified_count - prev_trained_count
            needs_build = verified_count >= min_package_episodes and (
                (not has_weights) or checkpoint_changed or (episode_growth >= growth_threshold)
            )
            reason = (
                'missing_weights'
                if (needs_build and not has_weights)
                else (
                    'episode_growth'
                    if (needs_build and episode_growth >= growth_threshold)
                    else (
                        'checkpoint_changed'
                        if (needs_build and checkpoint_changed)
                        else ('insufficient_episodes' if verified_count < min_package_episodes else 'weights_fresh')
                    )
                )
            )

            pkg_summary: dict[str, Any] = {
                'package_id': pkg,
                'verified_episodes': verified_count,
                'verified_pass_episodes': pass_count,
                'opsd_repair_episodes': repair_count,
                'has_weights': has_weights,
                'has_fresh_weights': has_weights and not needs_build,
                'previous_trained_episode_count': prev_trained_count,
                'episode_growth': episode_growth,
                'ready_for_lora': needs_build,
                'reason': reason,
            }

            if needs_build:
                pkg_work_dir = (Path(work_dir).resolve() / domain_name / pkg) if work_dir is not None else weights_dir
                dataset_path = pkg_work_dir / 'package_train_episodes.jsonl'
                weights_dir.mkdir(parents=True, exist_ok=True)
                pkg_work_dir.mkdir(parents=True, exist_ok=True)
                spooled = spool_dir / f'{pkg}.jsonl'
                tmp_dst = pkg_work_dir / '.package_train_episodes.jsonl.tmp'
                if spooled.is_file():
                    shutil.copyfile(spooled, tmp_dst)
                    os.replace(tmp_dst, dataset_path)
                else:
                    _atomic_write_text(dataset_path, '')
                dataset_sha256 = sha256_file_hex(dataset_path)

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
                    scratch_dir=pkg_work_dir,
                    priority=train_priority,
                )

                status = 'dry_run' if dry_run_train else 'dataset_ready'
                trained_count_out = prev_trained_count
                train_exit_code: int | None = None
                release_info: dict[str, Any] | None = None

                base_sleep_fields = {
                    'schema': SLEEP_STATE_SCHEMA,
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
                    'dataset_path': str(dataset_path) if work_dir is not None else dataset_path.name,
                    **({'work_dir': str(pkg_work_dir)} if work_dir is not None else {}),
                    'dataset_sha256': dataset_sha256,
                    'reason': reason,
                    'status': status,
                    'train_command': train_cmd,
                    'task_ids': sorted({ep['task_id'] for ep in episodes}),
                    'source_groups': sorted({ep['source_group'] for ep in episodes}),
                }

                if effective_train_adapters and not dry_run_train:
                    if not base_model or not checkpoint:
                        raise ValueError(
                            '--train-adapters requires both --base-model and --checkpoint (or pass --dry-run-train).'
                        )
                    chains_path = pkg_work_dir / 'chains_train.pkl'
                    sidecar_path = pkg_work_dir / 'teacher_topk_sidecar.jsonl'
                    topk_pkg_report: dict[str, Any] = {
                        'enabled': bool(topk_cfg['enabled']),
                        'reason': str(topk_cfg['reason']),
                        'sampler': topk_cfg['sampler'],
                    }
                    if Path(base_model).exists():
                        _tokenize_package_jsonl_to_chains(
                            dataset_path=dataset_path,
                            chains_out=chains_path,
                            base_model=str(base_model),
                        )
                    if topk_cfg['enabled']:
                        if tinker_topk_scorer is not None or Path(base_model).exists():
                            scorer_fn = tinker_topk_scorer or _prescore_package_tinker_topk
                            try:
                                sc_stats = scorer_fn(
                                    dataset_path=dataset_path,
                                    sidecar_out=sidecar_path,
                                    base_model=str(base_model),
                                    sampler=str(topk_cfg['sampler']),
                                    k=int(tinker_topk_k),
                                    key_file=tinker_topk_key_file,
                                )
                                if sidecar_path.is_file() and int((sc_stats or {}).get('sidecar_entries', 0)) > 0:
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
                                        scratch_dir=pkg_work_dir,
                                        priority=train_priority,
                                        topk_sidecar=sidecar_path,
                                        topk_kl_weight=float(tinker_topk_kl_weight),
                                    )
                                    base_sleep_fields['train_command'] = train_cmd
                                    topk_pkg_report.update({
                                        'used': True,
                                        'sidecar_entries': int((sc_stats or {}).get('sidecar_entries', 0)),
                                        'aligned_positions_total': int((sc_stats or {}).get('aligned_positions_total', 0)),
                                        'kl_weight': float(tinker_topk_kl_weight),
                                    })
                                else:
                                    topk_pkg_report.update({'used': False, 'reason': 'zero_aligned_entries'})
                            except Exception as exc:
                                print(
                                    json.dumps({
                                        'event': 'sleep_tinker_topk_skipped',
                                        'package_id': pkg,
                                        'reason': 'prescore_error',
                                        'error': f'{type(exc).__name__}: {exc}',
                                    }),
                                    file=sys.stderr,
                                    flush=True,
                                )
                                topk_pkg_report.update({
                                    'used': False,
                                    'reason': 'prescore_error',
                                    'error': f'{type(exc).__name__}: {exc}',
                                })
                        else:
                            topk_pkg_report.update({'used': False, 'reason': 'base_model_missing'})
                    base_sleep_fields['tinker_topk_distill'] = topk_pkg_report
                    # Release any transient CPU/GPU caches in the coordinator before spawning the GPU LoRA sub-unit
                    # so nested ledger units never double-book RAM on unified-memory GX10 hosts.
                    import gc
                    gc.collect()
                    try:
                        import torch as _torch
                        if _torch.cuda.is_available():
                            _torch.cuda.empty_cache()
                    except Exception:
                        pass
                    proc = subprocess.run(train_cmd, capture_output=True, text=True, check=False)
                    train_exit_code = proc.returncode
                    if proc.returncode != 0:
                        status = 'train_failed'
                        failed_state = {
                            **(prev_sleep_state or {}),
                            **base_sleep_fields,
                            'status': status,
                            'trained_episode_count': prev_trained_count,
                            'train_exit_code': train_exit_code,
                        }
                        _atomic_write_json(sleep_state_path, failed_state)
                        raise RuntimeError(
                            f'Adapter training failed for package {pkg} (exit {proc.returncode}): '
                            f'{proc.stderr.strip() or proc.stdout.strip()}'
                        )
                    factors_dir = pkg_work_dir / 'factors'
                    try:
                        release_info = export_lora_factors_to_weight_release(
                            factors_dir=factors_dir,
                            weights_dir=weights_dir,
                            package_id=pkg,
                            domain=domain_name,
                            base_native_identity=base_native_identity,
                            base_identity_json=base_identity_json,
                            base_model=base_model,
                            checkpoint=checkpoint,
                            lora_rank=lora_rank,
                            trained_episode_count=verified_count,
                            dataset_sha256=dataset_sha256,
                            extra_sleep_state={
                                **base_sleep_fields,
                                'status': 'trained',
                                'trained_episode_count': verified_count,
                                'train_exit_code': train_exit_code,
                                **({'trained_checkpoint_path': target_ckpt_path} if target_ckpt_path else {}),
                                **({'trained_checkpoint_sha256': target_ckpt_sha256} if target_ckpt_sha256 else {}),
                            },
                        )
                    except Exception as exc:
                        status = 'train_failed'
                        failed_state = {
                            **(prev_sleep_state or {}),
                            **base_sleep_fields,
                            'status': status,
                            'trained_episode_count': prev_trained_count,
                            'train_exit_code': train_exit_code,
                            'packaging_error': str(exc),
                        }
                        _atomic_write_json(sleep_state_path, failed_state)
                        raise RuntimeError(
                            f'Adapter factor packaging failed for package {pkg}: {exc}'
                        ) from exc
                    status = 'trained'
                    trained_count_out = verified_count
                    # Reclaim bulky per-package training scratch (`adapter/`, `chains_train.pkl`, `factors/`)
                    # immediately after the `.nnt` release is atomically persisted so multi-package passes
                    # stay bounded on NVMe disk.
                    for scratch_item in (pkg_work_dir / 'adapter', pkg_work_dir / 'factors', chains_path, sidecar_path):
                        try:
                            if scratch_item.is_dir():
                                shutil.rmtree(scratch_item, ignore_errors=True)
                            elif scratch_item.is_file():
                                scratch_item.unlink(missing_ok=True)
                        except OSError:
                            pass
                else:
                    # Never overwrite an existing servable `manifest.json` during dry-run or dataset prep;
                    # record Sleep Compiler bookkeeping solely in `sleep_state.json`.
                    sleep_state_payload = {
                        **(prev_sleep_state or {}),
                        **base_sleep_fields,
                        'status': status,
                        'trained_episode_count': trained_count_out,
                    }
                    if train_exit_code is not None:
                        sleep_state_payload['train_exit_code'] = train_exit_code
                    _atomic_write_json(sleep_state_path, sleep_state_payload)

                ready_entry: dict[str, Any] = {
                    'package_id': pkg,
                    'verified_episodes': verified_count,
                    'verified_pass_episodes': pass_count,
                    'opsd_repair_episodes': repair_count,
                    'episode_growth': episode_growth,
                    'reason': reason,
                    'lora_rank': lora_rank,
                    'dataset_path': str(dataset_path),
                    'sleep_state_path': str(sleep_state_path),
                    'dataset_sha256': dataset_sha256,
                    'status': status,
                    'train_command': train_cmd,
                    **({'tinker_topk_distill': base_sleep_fields['tinker_topk_distill']} if 'tinker_topk_distill' in base_sleep_fields else {}),
                }
                if release_info is not None:
                    ready_entry.update({
                        'artifact_id': release_info['artifact_id'],
                        'artifact_path': release_info['artifact_path'],
                        'manifest_path': release_info['manifest_path'],
                        'result_path': release_info['result_path'],
                        'manifest_digest': release_info['manifest_digest'],
                    })
                elif manifest_path.is_file():
                    ready_entry['manifest_path'] = str(manifest_path)
                packages_ready_for_lora.append(ready_entry)
                pkg_summary.update({
                    'dataset_path': str(dataset_path),
                    'sleep_state_path': str(sleep_state_path),
                    'status': status,
                    **({'artifact_id': release_info['artifact_id'], 'manifest_path': release_info['manifest_path'], 'result_path': release_info['result_path']} if release_info is not None else {}),
                })

            package_summaries[pkg] = pkg_summary
    finally:
        shutil.rmtree(spool_dir, ignore_errors=True)

    # 3b. Default-on Hierarchical Lexical LoRA + SVD Meta-Bank across trained domain `.nnt` packages (`--no-meta-bank` opts out)
    if build_meta_bank:
        meta_bank_summary = build_or_update_domain_meta_bank(
            domain_root=domain_root,
            out_dir=domain_root / '.natlang' / 'meta-bank',
            basis_rank=meta_bank_rank,
        )
    else:
        meta_bank_summary = {'built': False, 'reason': 'opted_out', 'domain': domain_name}

    meta_bank_pt: Path | None = None
    if meta_bank_summary.get('built') and meta_bank_summary.get('meta_bank_path'):
        meta_bank_pt = Path(meta_bank_summary['meta_bank_path'])
    elif build_meta_bank:
        existing_mb = domain_root / '.natlang' / 'meta-bank' / META_BANK_PT_FILENAME
        if existing_mb.is_file():
            meta_bank_pt = existing_mb

    low_dof_candidates: list[dict[str, Any]] = []
    low_dof_warm_started: list[dict[str, Any]] = []
    if meta_bank_pt is not None and meta_bank_pt.is_file():
        avail_dof = int(meta_bank_summary.get('num_components') or 0)
        resolved_identity: dict[str, str] | None = None
        if base_native_identity is not None:
            resolved_identity = _validate_native_identity(base_native_identity)
        elif base_identity_json is not None and Path(base_identity_json).is_file():
            resolved_identity = _load_base_identity_from_json(Path(base_identity_json))

        for pkg in valid_packages:
            ps = package_summaries[pkg]
            has_existing_weights = bool(ps.get('has_weights') or ps.get('has_fresh_weights'))
            if (not has_existing_weights) and (0 < ps['verified_episodes'] < min_package_episodes):
                cand_entry: dict[str, Any] = {
                    'package_id': pkg,
                    'verified_episodes': ps['verified_episodes'],
                    'meta_bank_path': str(meta_bank_pt),
                    'available_dof': avail_dof,
                }
                low_dof_candidates.append(cand_entry)
                if ps['verified_episodes'] >= 2:
                    weights_dir = domain_root / 'packages' / pkg / '.natlang' / 'weights'
                    try:
                        fit_inputs = _compute_low_dof_package_fit_inputs(
                            domain_root=domain_root,
                            pkg=pkg,
                            episodes=by_pkg.get(pkg, ()),
                            by_pkg=by_pkg,
                            meta_bank_pt=meta_bank_pt,
                        )
                        warm = fit_low_dof_package_from_meta_bank(
                            meta_bank_pt,
                            package_id=pkg,
                            target_factors=fit_inputs.get('target_factors'),
                            package_weights=fit_inputs.get('package_weights'),
                            weights_out=weights_dir,
                            domain=domain_name,
                            base_native_identity=resolved_identity,
                            trained_episode_count=int(ps['verified_episodes']),
                        )
                        rel = warm.get('release') or {}
                        warm_entry = {
                            'package_id': pkg,
                            'verified_episodes': int(ps['verified_episodes']),
                            'dof': int(warm['dof']),
                            'fit_mode': fit_inputs.get('fit_mode', 'mean_prior'),
                            **({'package_weights': fit_inputs['package_weights']} if 'package_weights' in fit_inputs else {}),
                            'meta_bank_path': str(meta_bank_pt),
                            'artifact_id': rel.get('artifact_id'),
                            'artifact_path': rel.get('artifact_path'),
                            'manifest_path': rel.get('manifest_path'),
                            'result_path': rel.get('result_path'),
                            'shared_basis_core': warm.get('shared_basis_core'),
                        }
                        low_dof_warm_started.append(warm_entry)
                        cand_entry['warm_started'] = True
                        cand_entry['fit_mode'] = fit_inputs.get('fit_mode', 'mean_prior')
                        cand_entry['artifact_id'] = rel.get('artifact_id')
                        ps.update({
                            'has_weights': True,
                            'warm_started_from_meta_bank': True,
                            'status': 'warm_started_meta_bank',
                            'artifact_id': rel.get('artifact_id'),
                            'manifest_path': rel.get('manifest_path'),
                            'result_path': rel.get('result_path'),
                        })
                    except Exception as exc:
                        cand_entry['warm_start_error'] = str(exc)

    # 4. Default-on Hindsight KB overlay (`domains/<domain>/.natlang/hkb/hkb_overlay.sqlite`) + adaptation-priors.json
    #    whenever run_dirs or domain KB exist (`--no-refresh-hkb` opts out).
    hkb_entries = 0
    hkb_overlay_path = domain_root / '.natlang' / 'hkb' / 'hkb_overlay.sqlite'
    adaptation_priors_path = domain_root / '.natlang' / 'adaptation-priors.json'
    hkb_summary: dict[str, Any] | None = None
    domain_kb_dir = domain_root / '.natlang' / 'kb'
    domain_kb_exists = (domain_kb_dir.is_dir() and any(domain_kb_dir.iterdir())) or hkb_overlay_path.is_file()
    do_refresh_hkb = bool(refresh_hkb) and (bool(run_dirs) or domain_kb_exists)
    if do_refresh_hkb:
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
            test_trigram_encoder=hkb_test_trigram_encoder,
            pplx_revision=hkb_pplx_revision,
            warmstart_dir=hkb_warmstart_dir,
            writer_checkpoint=hkb_writer_checkpoint,
            encoder_device=hkb_encoder_device,
            domain_filter=domain_root.name,
            write_opsd_calls=False,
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
        'hkb_refreshed': bool(do_refresh_hkb),
        'hkb_entries': hkb_entries,
        'hkb_overlay_path': str(hkb_overlay_path) if hkb_overlay_path.is_file() else None,
        'adaptation_priors_path': str(adaptation_priors_path) if adaptation_priors_path.is_file() else None,
        'meta_bank': meta_bank_summary,
        'tinker_topk_distill': topk_cfg,
        'low_dof_candidates': low_dof_candidates,
        'low_dof_warm_started': low_dof_warm_started,
        'kb_compacted': kb_compacted,
        'clusters': clusters,
    }
    if hkb_summary is not None:
        report['hkb_pipeline_counts'] = hkb_summary['counts']

    out_path = Path(report_out).resolve() if report_out is not None else (domain_root / '.natlang' / 'sleep_compiler_report.json')
    _atomic_write_json(out_path, report)
    report['report_path'] = str(out_path)
    return report


def _infer_package_id_from_weights_dir(weights_dir: Path) -> str | None:
    parts = Path(weights_dir).resolve().parts
    for idx in range(len(parts) - 3):
        if parts[idx] == 'packages' and parts[idx + 2] == '.natlang' and parts[idx + 3] == 'weights':
            return parts[idx + 1]
    return None


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='Autonomous background Sleep Compiler for Disk-Backed MoE package LoRAs, HKB overlay, and Layer-1 KB consolidation.'
    )
    parser.add_argument('domain_pos', nargs='?', default=None, help='Living domain directory or name under domains/<domain>')
    parser.add_argument('--domain', dest='domain_flags', action='append', default=[], help='Living domain directory or name under domains/<domain> (repeatable)')
    parser.add_argument('--all-domains', action='store_true', help='Discover and run Sleep Compiler across all living domains under domains/* (e.g. data-analytics, knowledge-operations, legal-evidence, software-engineering)')
    parser.add_argument('--domains-root', type=Path, default=None, help='Optional domains root directory for --all-domains (default: <repo>/domains)')
    parser.add_argument('--run-dir', action='append', type=Path, default=[], help='Completed evolve run directory (repeatable)')
    parser.add_argument('--runs-glob', action='append', default=[], help='Glob pattern matching completed evolve run directories (repeatable)')
    parser.add_argument('--manifest', action='append', default=[], help='Explicit held-out manifest.json path(s)')
    parser.add_argument('--exclusions', action='append', type=Path, default=[], help='Additional exclusions.json path(s)')
    parser.add_argument('--min-package-episodes', type=int, default=10, help='Minimum verified episodes per package to prepare LoRA training (default 10)')
    parser.add_argument('--growth-threshold', type=int, default=10, help='Minimum new verified episodes since last weight build to trigger rebuild (default 10)')
    parser.add_argument('--lora-rank', type=int, default=32, help='LoRA rank for fast per-package adapters (e.g., 32 or 48; default 32)')
    parser.add_argument('--lora-alpha', type=float, default=None, help='Optional LoRA alpha override when packaging factors')
    parser.add_argument('--train-adapters', action=argparse.BooleanOptionalAction, default=None,
                        help='Invoke memory-ledgered LoRA adapter training for ready packages '
                             '(default: auto-on when both --base-model and --checkpoint are supplied; --no-train-adapters opts out)')
    parser.add_argument('--dry-run-train', action='store_true', help='Emit exact ledgered LoRA training commands without executing training')
    parser.add_argument('--package-factors-dir', type=Path, default=None, help='Standalone mode: package an already-trained exp0_sft.py --export-factors-dir directory into a servable natlang.adapters/v1 + .nnt release')
    parser.add_argument('--weights-out', type=Path, default=None, help='Output weights directory for --package-factors-dir (defaults to <domain>/packages/<package-id>/.natlang/weights)')
    parser.add_argument('--package-id', default=None, help='Package identifier for --package-factors-dir (inferred from --weights-out when omitted)')
    parser.add_argument('--base-identity-json', type=Path, default=None, help='JSON file containing exact 4-field base NativeModelIdentity')
    parser.add_argument('--trained-episode-count', type=int, default=None, help='Optional trained episode count recorded in sleep_state.json for --package-factors-dir')
    parser.add_argument('--dataset-sha256', default=None, help='Optional dataset SHA-256 recorded in sleep_state.json for --package-factors-dir')
    parser.add_argument('--base-model', default=None, help='Base model path passed to exp0_sft.py --base')
    parser.add_argument('--checkpoint', default=None, help='Starting checkpoint path passed to exp0_sft.py --checkpoint')
    parser.add_argument('--work-dir', type=Path, default=None, help='Scratch directory for per-package datasets, chains, and factor exports (keeps packages/<pkg>/.natlang/weights lean)')
    parser.add_argument('--train-budget-gb', type=float, default=48.0, help='Memory ledger budget (GiB) for emitted/invoked LoRA training commands')
    parser.add_argument('--train-priority', default='low', choices=('low', 'medium', 'high'), help='Memory ledger priority for emitted/invoked LoRA training commands (default: low)')
    parser.add_argument('--tinker-topk-distill', action=argparse.BooleanOptionalAction, default=True,
                        help='Pre-score package LoRA episodes with Tinker top-K teacher logprobs when a Tinker API '
                             'key is available (default: on; --no-tinker-topk-distill opts out; gracefully skips offline)')
    parser.add_argument('--tinker-topk-sampler', default=None,
                        help='Override Tinker sampler path (tinker://...) or base model for package LoRA top-K distillation')
    parser.add_argument('--tinker-topk-k', type=int, default=16,
                        help='Teacher top-K per position for package LoRA distillation (default 16, clamped <= 20)')
    parser.add_argument('--tinker-topk-kl-weight', type=float, default=0.7,
                        help='KL weight passed to exp0_sft.py when Tinker top-K sidecar is present (default 0.7)')
    parser.add_argument('--tinker-topk-key-file', type=Path, default=None,
                        help='Optional Tinker API key file for package LoRA top-K pre-scoring')
    parser.add_argument('--refresh-hkb', action=argparse.BooleanOptionalAction, default=True,
                        help='Refresh domains/<domain>/.natlang/hkb/hkb_overlay.sqlite and adaptation-priors.json '
                             'whenever run dirs or domain KB exist (default: on; --no-refresh-hkb opts out)')
    parser.add_argument('--test-trigram-encoder', action='store_true',
                        help='Explicitly opt into the toy trigram HKB encoder for offline unit tests only')
    parser.add_argument('--hkb-pplx-revision', default=None, help='Pinned HF revision SHA for PPLXBlockEncoder HKB writer')
    parser.add_argument('--hkb-warmstart-dir', type=Path, default=None, help='Optional hindsight-kb warmstart dir for HKB writer')
    parser.add_argument('--hkb-writer-checkpoint', type=Path, default=None, help='Optional trained Position-Memory/HKB writer checkpoint')
    parser.add_argument('--hkb-encoder-device', default='auto', help='Device for neural HKB writer (auto, cpu, cuda)')
    parser.add_argument('--no-meta-bank', action='store_true', help='Opt out of default-on domain SVD Meta-Bank extraction across trained package .nnt LoRAs')
    parser.add_argument('--meta-bank-rank', type=int, default=32, help='Shared SVD basis rank for domain meta-bank extraction (default 32)')
    parser.add_argument('--skip-consolidate', action='store_true', help='Skip running `node ts-host/dist/cli/main.js evolve consolidate <domain> --prune --json`')
    parser.add_argument('--node-bin', default=None, help='Explicit node binary for evolve consolidate')
    parser.add_argument('--python-bin', default=None, help='Explicit python binary for emitted/invoked training commands')
    parser.add_argument('--report-out', type=Path, default=None, help='Output path for the JSON sleep-pass report')
    args = parser.parse_args(argv)
    # Keep legacy `.domain_flag` attribute populated when a single --domain is passed.
    args.domain_flag = args.domain_flags[0] if args.domain_flags else None
    if args.package_factors_dir is not None:
        if args.weights_out is None and not ((args.domain_flag or args.domain_pos) and args.package_id):
            parser.error('--package-factors-dir requires --weights-out or both --domain and --package-id')
    elif not (args.all_domains or args.domain_flags or args.domain_pos):
        parser.error('domain directory is required (pass positional DOMAIN, --domain PATH, or --all-domains)')
    return args


def _resolve_target_domains(args: argparse.Namespace) -> list[Path]:
    targets: list[Path] = []
    seen: set[Path] = set()
    if getattr(args, 'all_domains', False):
        for dom in discover_all_domains(getattr(args, 'domains_root', None)):
            if dom not in seen:
                seen.add(dom)
                targets.append(dom)
    for raw in (*(getattr(args, 'domain_flags', None) or ()), *( [args.domain_pos] if args.domain_pos else [] )):
        dom = _resolve_domain_root(raw)
        if dom not in seen:
            seen.add(dom)
            targets.append(dom)
    if not targets:
        raise FileNotFoundError('No living domain directories found to compile.')
    return targets


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    if args.package_factors_dir is not None:
        domain_arg = args.domain_flag or args.domain_pos
        domain_root = _resolve_domain_root(domain_arg) if domain_arg else None
        domain_name = domain_root.name if domain_root is not None else None
        weights_out = args.weights_out
        pkg_id = args.package_id
        if weights_out is None:
            assert domain_root is not None and pkg_id
            weights_out = domain_root / 'packages' / pkg_id / '.natlang' / 'weights'
        if not pkg_id:
            pkg_id = _infer_package_id_from_weights_dir(weights_out)
        if not pkg_id:
            raise ValueError('--package-id is required when it cannot be inferred from --weights-out')
        raw_argv = list(argv) if argv is not None else sys.argv[1:]
        explicit_rank = any(a == '--lora-rank' or a.startswith('--lora-rank=') for a in raw_argv)
        summary = export_lora_factors_to_weight_release(
            factors_dir=args.package_factors_dir,
            weights_dir=weights_out,
            package_id=pkg_id,
            domain=domain_name,
            base_identity_json=args.base_identity_json,
            base_model=args.base_model,
            checkpoint=args.checkpoint,
            lora_rank=args.lora_rank if explicit_rank else None,
            lora_alpha=args.lora_alpha,
            trained_episode_count=args.trained_episode_count,
            dataset_sha256=args.dataset_sha256,
        )
        print(json.dumps(summary, indent=2, ensure_ascii=False))
        return 0

    target_domains = _resolve_target_domains(args)
    run_dirs = _discover_run_dirs(args.run_dir, args.runs_glob)
    if len(target_domains) == 1 and not getattr(args, 'all_domains', False):
        domain_root = target_domains[0]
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
            hkb_test_trigram_encoder=args.test_trigram_encoder,
            hkb_pplx_revision=args.hkb_pplx_revision,
            hkb_warmstart_dir=args.hkb_warmstart_dir,
            hkb_writer_checkpoint=args.hkb_writer_checkpoint,
            hkb_encoder_device=args.hkb_encoder_device,
            run_consolidate=not args.skip_consolidate,
            build_meta_bank=not args.no_meta_bank,
            meta_bank_rank=args.meta_bank_rank,
            base_model=args.base_model,
            checkpoint=args.checkpoint,
            base_identity_json=args.base_identity_json,
            work_dir=args.work_dir,
            train_budget_gb=args.train_budget_gb,
            train_priority=args.train_priority,
            tinker_topk_distill=args.tinker_topk_distill,
            tinker_topk_sampler=args.tinker_topk_sampler,
            tinker_topk_k=args.tinker_topk_k,
            tinker_topk_kl_weight=args.tinker_topk_kl_weight,
            tinker_topk_key_file=args.tinker_topk_key_file,
            node_bin=args.node_bin,
            python_bin=args.python_bin,
            report_out=args.report_out,
        )
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 0

    domain_reports: dict[str, Any] = {}
    for domain_root in target_domains:
        dom_report_out = None
        if args.report_out is not None:
            ro = Path(args.report_out)
            if ro.suffix == '.json':
                dom_report_out = ro.with_name(f'{ro.stem}-{domain_root.name}{ro.suffix}')
            else:
                dom_report_out = ro / f'sleep-compiler-{domain_root.name}-report.json'
        domain_reports[domain_root.name] = run_sleep_compile(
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
            hkb_test_trigram_encoder=args.test_trigram_encoder,
            hkb_pplx_revision=args.hkb_pplx_revision,
            hkb_warmstart_dir=args.hkb_warmstart_dir,
            hkb_writer_checkpoint=args.hkb_writer_checkpoint,
            hkb_encoder_device=args.hkb_encoder_device,
            run_consolidate=not args.skip_consolidate,
            build_meta_bank=not args.no_meta_bank,
            meta_bank_rank=args.meta_bank_rank,
            base_model=args.base_model,
            checkpoint=args.checkpoint,
            base_identity_json=args.base_identity_json,
            work_dir=args.work_dir,
            train_budget_gb=args.train_budget_gb,
            train_priority=args.train_priority,
            tinker_topk_distill=args.tinker_topk_distill,
            tinker_topk_sampler=args.tinker_topk_sampler,
            tinker_topk_k=args.tinker_topk_k,
            tinker_topk_kl_weight=args.tinker_topk_kl_weight,
            tinker_topk_key_file=args.tinker_topk_key_file,
            node_bin=args.node_bin,
            python_bin=args.python_bin,
            report_out=dom_report_out,
        )
    domains_root_eff = (
        Path(args.domains_root).resolve()
        if getattr(args, 'domains_root', None) is not None
        else (target_domains[0].parent if target_domains else (REPO_ROOT / 'domains'))
    )
    unified_meta_bank: dict[str, Any] = {'built': False, 'reason': 'disabled'}
    if not args.no_meta_bank:
        unified_meta_bank = build_unified_cross_domain_meta_bank(
            domains_root=domains_root_eff,
            target_domains=target_domains,
            basis_rank=int(args.meta_bank_rank),
        )
    federated_hkb: dict[str, Any] = {'built': False, 'reason': 'disabled'}
    if args.refresh_hkb:
        federated_hkb = build_federated_multi_domain_hkb(
            domains_root=domains_root_eff,
            target_domains=target_domains,
        )
    multi_report = {
        'schema': 'natlang.sleep-compiler-multi-report/1',
        'timestamp': _utc_now_iso(),
        'domains': [d.name for d in target_domains],
        'run_dirs_scanned': [str(d) for d in run_dirs],
        'total_packages_ready': sum(len(r['packages_ready_for_lora']) for r in domain_reports.values()),
        'unified_meta_bank': unified_meta_bank,
        'federated_hkb': federated_hkb,
        'domain_reports': domain_reports,
    }
    if args.report_out is not None and Path(args.report_out).suffix == '.json':
        _atomic_write_json(Path(args.report_out).resolve(), multi_report)
    print(json.dumps(multi_report, indent=2, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
