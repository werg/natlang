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
import json
import math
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


def _normalize_adapter_param_name(raw_name: str) -> str:
    name = raw_name.strip()
    if name.startswith('port.hf.') and '.layers.' in name:
        return name
    if name.startswith('model.layers.'):
        return 'port.hf.' + name
    if name.startswith('layers.'):
        return 'port.hf.model.' + name
    raise ValueError(
        f'Unsupported LoRA parameter name {raw_name!r}; expected model.layers.* or port.hf.model.layers.*'
    )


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
    for key, tensor in raw_tensors.items():
        if key.startswith('lora_A.'):
            raw_name = key[len('lora_A.'):]
            norm_name = _normalize_adapter_param_name(raw_name)
            pair_a[norm_name] = (raw_name, tensor)
        elif key.startswith('lora_B.'):
            raw_name = key[len('lora_B.'):]
            norm_name = _normalize_adapter_param_name(raw_name)
            pair_b[norm_name] = (raw_name, tensor)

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
    for name in param_names:
        raw_name, a_raw = pair_a[name]
        _, b_raw = pair_b[name]
        a_t = a_raw.detach().to(device='cpu', dtype=torch.float32).contiguous()
        b_t = b_raw.detach().to(device='cpu', dtype=torch.float32).contiguous()
        if not bool(torch.isfinite(a_t).all()) or not bool(torch.isfinite(b_t).all()):
            raise ValueError(f'Non-finite LoRA factor tensor for {name}')
        mat_scale = scales.get(raw_name, scales.get(name, target_scale))
        if abs(float(mat_scale) - target_scale) > 1e-12:
            b_t = (b_t * (float(mat_scale) / target_scale)).contiguous()
        cur_rank = int(a_t.shape[-2])
        if cur_rank < rank:
            a_pad = torch.zeros((*a_t.shape[:-2], rank, a_t.shape[-1]), dtype=torch.float32)
            a_pad[..., :cur_rank, :] = a_t
            b_pad = torch.zeros((*b_t.shape[:-1], rank), dtype=torch.float32)
            b_pad[..., :, :cur_rank] = b_t
            a_t, b_t = a_pad, b_pad
        nnt_tensors[f'lora_A.{name}'] = a_t
        nnt_tensors[f'lora_B.{name}'] = b_t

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
    _, verified_id = decode_native_tensor_artifact(artifact_bytes)
    if verified_id != artifact_id:
        raise RuntimeError(f'Encoded .nnt artifact ID mismatch: {verified_id} != {artifact_id}')

    artifacts_dir = wdir / 'artifacts'
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = artifacts_dir / f'{artifact_id}.nnt'
    write_bytes_durable(artifact_path, artifact_bytes)
    artifact_file_sha = sha256_hex(artifact_bytes)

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
    }
    if domain:
        receipts['domain'] = str(domain)
    if eff_dataset_sha:
        receipts['dataset_sha256'] = str(eff_dataset_sha)
    if isinstance(policy_manifest.get('effective_policy_sha256'), str) and policy_manifest['effective_policy_sha256']:
        receipts['effective_policy_sha256'] = policy_manifest['effective_policy_sha256']
    if policy_manifest.get('learner_step') is not None:
        receipts['learner_step'] = int(policy_manifest['learner_step'])

    manifest_payload = _seal_weights_manifest({
        'schema': WEIGHTS_MANIFEST_SCHEMA,
        'program': {'id': program_id, 'buildHash': build_hash},
        'base': dict(identity),
        'tree': tree,
        'bindings': bindings,
        'artifacts': artifacts_entries,
        'families': [],
        'memberships': [],
        'softStates': [],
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
        'softStates': [],
        'softStateFiles': {},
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
        'base_native_identity': dict(identity),
        'cleaned_scratch': cleaned_scratch,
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
) -> list[str]:
    unit_suffix = dataset_sha256[:8]
    safe_pkg = ''.join(ch if (ch.isalnum() or ch == '-') else '-' for ch in pkg.lower()).strip('-') or 'pkg'
    unit_name = f'sleep-lora-{safe_pkg}-{unit_suffix}'
    work_root = scratch_dir or weights_dir
    adapter_out = work_root / 'adapter'
    factors_out = work_root / 'factors'
    chains_path = work_root / 'chains_train.pkl'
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
    base_native_identity: Mapping[str, Any] | None = None,
    base_identity_json: Path | None = None,
    work_dir: Path | None = None,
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

        # 3. Identify packages ready for LoRA / soft-prompt weight build & write datasets + sleep_state.json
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

                if train_adapters and not dry_run_train:
                    if not base_model or not checkpoint:
                        raise ValueError(
                            '--train-adapters requires both --base-model and --checkpoint (or pass --dry-run-train).'
                        )
                    chains_path = pkg_work_dir / 'chains_train.pkl'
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
    parser.add_argument('--domain', dest='domain_flag', default=None, help='Living domain directory or name under domains/<domain>')
    parser.add_argument('--run-dir', action='append', type=Path, default=[], help='Completed evolve run directory (repeatable)')
    parser.add_argument('--runs-glob', action='append', default=[], help='Glob pattern matching completed evolve run directories (repeatable)')
    parser.add_argument('--manifest', action='append', default=[], help='Explicit held-out manifest.json path(s)')
    parser.add_argument('--exclusions', action='append', type=Path, default=[], help='Additional exclusions.json path(s)')
    parser.add_argument('--min-package-episodes', type=int, default=10, help='Minimum verified episodes per package to prepare LoRA training (default 10)')
    parser.add_argument('--growth-threshold', type=int, default=10, help='Minimum new verified episodes since last weight build to trigger rebuild (default 10)')
    parser.add_argument('--lora-rank', type=int, default=32, help='LoRA rank for fast per-package adapters (e.g., 32 or 48; default 32)')
    parser.add_argument('--lora-alpha', type=float, default=None, help='Optional LoRA alpha override when packaging factors')
    parser.add_argument('--train-adapters', action='store_true', help='Invoke memory-ledgered LoRA adapter training for ready packages')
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
    parser.add_argument('--refresh-hkb', action='store_true', help='Refresh domains/<domain>/.natlang/hkb/hkb_overlay.sqlite and adaptation-priors.json')
    parser.add_argument('--skip-consolidate', action='store_true', help='Skip running `node ts-host/dist/cli/main.js evolve consolidate <domain> --prune --json`')
    parser.add_argument('--node-bin', default=None, help='Explicit node binary for evolve consolidate')
    parser.add_argument('--python-bin', default=None, help='Explicit python binary for emitted/invoked training commands')
    parser.add_argument('--report-out', type=Path, default=None, help='Output path for the JSON sleep-pass report')
    args = parser.parse_args(argv)
    if args.package_factors_dir is not None:
        if args.weights_out is None and not ((args.domain_flag or args.domain_pos) and args.package_id):
            parser.error('--package-factors-dir requires --weights-out or both --domain and --package-id')
    elif not (args.domain_flag or args.domain_pos):
        parser.error('domain directory is required (pass positional DOMAIN or --domain PATH)')
    return args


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
        base_identity_json=args.base_identity_json,
        work_dir=args.work_dir,
        train_budget_gb=args.train_budget_gb,
        node_bin=args.node_bin,
        python_bin=args.python_bin,
        report_out=args.report_out,
    )
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
