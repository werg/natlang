#!/usr/bin/env python3
"""End-to-end few-shot live per-program compiler benchmark (natlang.fewshot-program-compile-eval/1).

Executes the live 3-step per-program optimization loop against an attested SGLang/native actor without
reinventing compiler, adapter, or rollout mechanisms:

  Step 1 (Baseline):   Run live execution on each target program's disjoint held test cases + a cross-program
                       regression set, recording exact pass rate, call count, prompt tokens, completion tokens,
                       and sealed per-(task, sample) seeds.
  Step 2 (Few-shot):   From ONLY K=3..10 native train episodes of each program (disjoint on task ID, split_group,
                       and source_groups), build the program's local KB support overlay + soft prompt state +
                       inference-time LoRA adapter using the existing mechanisms:
                         - program_tune.episode_turns() + natlang_neuralese.tune.build (softStates=True + LoRA),
                         - live/offline Mode-P T3 CompiledSiteService (POST /v1/natlang/compile-site/support/record
                           & POST /v1/natlang/compile-site or refine_compiled_site),
                         - live actor store upload (PUT /v1/neuralese/native-tensor-artifacts/<id>,
                           PUT /v1/neuralese/native-states/<id>).
  Step 3 (Compiled):   Attach each program's compiled artifacts to the live actor and re-run the EXACT same held
                       test cases (matched seeds) + cross-program regression set, emitting a paired JSON receipt
                       comparing before vs. after pass rate, call count, prompt tokens, completion tokens, and
                       cross-program invariance.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import copy
import hashlib
import json
import math
import os
import random
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO), str(HERE)]

from natlang_neuralese.common.hashing import sha256_file_hex  # noqa: E402
from natlang_neuralese.common.jsonio import read_jsonl, write_json_durable  # noqa: E402
from natlang_neuralese.common.sampling import rl_sampling_controls  # noqa: E402

RECEIPT_SCHEMA = 'natlang.fewshot-program-compile-eval/1'
DEFAULT_MIN_TRAIN_EPISODES = 3
DEFAULT_MAX_TRAIN_EPISODES = 10
DEFAULT_PARAMETERIZATION = 'native-subspace'
DEFAULT_TARGET_CLASSES = 'attention'
DEFAULT_ANCHOR_KL = 0.05
DEFAULT_PROX_LAMBDA = 1e-3
DEFAULT_EPISODE_BALANCED = True
DEFAULT_QUERY_GATE = True
DEFAULT_MIN_QUERY_GAIN = 2e-4
DEFAULT_LEVEL_LR_SCALE = 0.25
DEFAULT_PER_FUNCTION = True
DEFAULT_FOLDER_RANK = 4
DEFAULT_LAMBDA_RANK = 2
DEFAULT_SEED_BASE = 20261207


def _parse_target_classes(raw: str | list[str] | tuple[str, ...] | None) -> list[str] | None:
    if raw is None:
        return None
    if isinstance(raw, str):
        items = [part.strip() for part in raw.split(',') if part.strip()]
    else:
        items = [str(part).strip() for part in raw if str(part).strip()]
    if not items or any(item.lower() == 'all' for item in items):
        return None
    return items
DEFAULT_SAMPLES = 2
DEFAULT_TRAIN_SAMPLES = 4
DEFAULT_WORKERS = 8
DEFAULT_CASE_SECONDS = 900
DEFAULT_MAX_MODEL_REQUESTS = 40
DEFAULT_MAX_TURNS = 128
DEFAULT_CONTEXT_TOKENS = 131072
DEFAULT_TOP_P = 0.95


# --------------------------------------------------------------------------- Provenance & HTTP helpers


def _git_provenance(repo: Path = REPO) -> dict[str, Any]:
    def _run(args: list[str]) -> str | None:
        try:
            res = subprocess.run(args, cwd=repo, capture_output=True, text=True, timeout=10, check=False)
            return res.stdout.strip() if res.returncode == 0 else None
        except OSError:
            return None

    rev = _run(['git', 'rev-parse', 'HEAD'])
    status = _run(['git', 'status', '--porcelain'])
    return {'git_rev': rev, 'dirty': bool(status)}


def _http_json(
    url: str,
    *,
    method: str = 'GET',
    payload: dict[str, Any] | None = None,
    timeout: float = 60.0,
    headers: dict[str, str] | None = None,
) -> dict[str, Any]:
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode('utf-8')
    req_headers = {'accept': 'application/json', **(headers or {})}
    if data is not None:
        req_headers['content-type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode('utf-8')
        return json.loads(raw) if raw.strip() else {}


def _http_put_bytes(
    url: str,
    data: bytes,
    *,
    timeout: float = 120.0,
    headers: dict[str, str] | None = None,
) -> dict[str, Any]:
    req_headers = {'content-type': 'application/octet-stream', **(headers or {})}
    req = urllib.request.Request(url, data=data, headers=req_headers, method='PUT')
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode('utf-8')
        return json.loads(raw) if raw.strip() else {}


def required_sglang_adapter_rank(
    rank: int,
    *,
    parameterization: str = DEFAULT_PARAMETERIZATION,
    target_classes: str | list[str] | tuple[str, ...] | None = DEFAULT_TARGET_CLASSES,
    per_function: bool = False,
    folder_rank: int = 0,
    lambda_rank: int = 0,
) -> int:
    """Minimum SGLang fused adapter slot rank required for the requested tune.build adapter config.

    For `native-subspace` (`xs`), stacked `tree`/`folder`/`lambda` adapters share one canonical basis and fold inside
    `max(rank, folder_rank, lambda_rank)` (`native_adapters.lowrank_factors`). For `free-lora`, stacked levels
    concatenate ranks across `rank + folder_rank + lambda_rank`.
    """
    if parameterization == 'soft-only':
        return 0
    if per_function:
        r_tree = max(0, int(rank))
        r_folder = max(0, int(folder_rank))
        r_lambda = max(0, int(lambda_rank))
        effective_rank = max(r_tree, r_folder, r_lambda) if parameterization == 'native-subspace' else (r_tree + r_folder + r_lambda)
    else:
        effective_rank = int(rank)
    if effective_rank <= 0:
        return 0
    parsed = _parse_target_classes(target_classes)
    if parsed is None or 'attention' in parsed:
        return 3 * effective_rank
    if 'mlp' in parsed:
        return 2 * effective_rank
    return effective_rank


def verify_actor_for_compile(
    actor_info: dict[str, Any],
    *,
    checkpoint: Path | None = None,
    compile_mode: str = 'auto',
    rank: int = 8,
    parameterization: str = DEFAULT_PARAMETERIZATION,
    target_classes: str | list[str] | tuple[str, ...] | None = DEFAULT_TARGET_CLASSES,
    per_function: bool = False,
    folder_rank: int = DEFAULT_FOLDER_RANK,
    lambda_rank: int = DEFAULT_LAMBDA_RANK,
) -> dict[str, Any]:
    """Fail-closed attestation of checkpoint SHA-256 identity and SGLang LoRA adapter slot/rank capacity."""
    verified: dict[str, Any] = {'checkpoint_verified': False, 'sglang_adapters_verified': False}
    actor_sha = actor_info.get('checkpoint_sha256')
    if checkpoint is not None and actor_sha:
        ckpt_path = Path(checkpoint)
        if not ckpt_path.is_file():
            raise FileNotFoundError(f'checkpoint file not found: {ckpt_path}')
        ckpt_sha = sha256_file_hex(ckpt_path)
        if ckpt_sha != str(actor_sha):
            raise ValueError(
                f'checkpoint SHA-256 mismatch: local {ckpt_path} has {ckpt_sha}, '
                f'but live actor at {actor_info.get("endpoint")} serves {actor_sha}; '
                'refusing to compile or evaluate weights built for a different checkpoint'
            )
        verified['checkpoint_verified'] = True
        verified['checkpoint_sha256'] = ckpt_sha

    uses_tune = compile_mode in ('tune', 'both') or (compile_mode == 'auto' and checkpoint is not None)
    req_rank = required_sglang_adapter_rank(
        rank,
        parameterization=parameterization,
        target_classes=target_classes,
        per_function=per_function,
        folder_rank=folder_rank,
        lambda_rank=lambda_rank,
    )
    if uses_tune and req_rank > 0:
        is_sglang = (
            actor_info.get('serving_engine') == 'sglang'
            or actor_info.get('sglang_adapter_slots') is not None
            or actor_info.get('sglang_adapter_rank') is not None
        )
        if is_sglang:
            slots = actor_info.get('sglang_adapter_slots')
            slot_rank = actor_info.get('sglang_adapter_rank')
            if slots is None or int(slots) <= 0:
                raise ValueError(
                    f'SGLang actor at {actor_info.get("endpoint")} reports sglang_adapter_slots={slots!r} '
                    f'(requires > 0 for compile_mode={compile_mode!r}, parameterization={parameterization!r}, '
                    f'rank={rank}); relaunch the actor with '
                    f'--sglang-adapter-slots 8 --sglang-adapter-rank {max(32, req_rank)} --sglang-kv-gb 12'
                )
            if slot_rank is None or int(slot_rank) < req_rank:
                raise ValueError(
                    f'SGLang actor at {actor_info.get("endpoint")} reports sglang_adapter_rank={slot_rank!r}, '
                    f'which is below required fused slot rank {req_rank} '
                    f'(rank={rank}, target_classes={_parse_target_classes(target_classes) or "all"}; '
                    'fused qkv_proj requires 3*rank); relaunch the actor with '
                    f'--sglang-adapter-slots {max(8, int(slots))} --sglang-adapter-rank {max(32, req_rank)} '
                    '--sglang-kv-gb 12'
                )
            verified['sglang_adapters_verified'] = True
            verified['sglang_adapter_slots'] = int(slots)
            verified['sglang_adapter_rank'] = int(slot_rank)
            verified['required_sglang_adapter_rank'] = req_rank
    return verified


def attest_actor(
    endpoint: str,
    *,
    compile_site_url: str | None = None,
    timeout: float = 30.0,
    checkpoint: Path | None = None,
    compile_mode: str | None = None,
    rank: int = 8,
    parameterization: str = DEFAULT_PARAMETERIZATION,
    target_classes: str | list[str] | tuple[str, ...] | None = DEFAULT_TARGET_CLASSES,
    per_function: bool = False,
    folder_rank: int = DEFAULT_FOLDER_RANK,
    lambda_rank: int = DEFAULT_LAMBDA_RANK,
) -> dict[str, Any]:
    """Attest the live SGLang/native actor via GET /v1/neuralese/info and probe T3 compile-site health."""
    base = endpoint.rstrip('/')
    info = _http_json(f'{base}/v1/neuralese/info', timeout=timeout)
    native_state = info.get('native_state') or {}
    rl_binding = info.get('rl_policy_binding') or {}
    serving_engine = rl_binding.get('serving_engine') if isinstance(rl_binding.get('serving_engine'), dict) else {}
    capabilities = list(info.get('capabilities') or ())
    t3_url = (compile_site_url or '').rstrip('/') or base
    t3_health = None
    if compile_site_url or 'compiler.compile-site' in capabilities:
        try:
            t3_health = _http_json(f'{t3_url}/v1/natlang/compile-site/health', timeout=timeout)
        except (urllib.error.URLError, OSError, ValueError):
            if compile_site_url:
                raise
    sglang_adapter_slots = info.get('sglang_adapter_slots')
    if sglang_adapter_slots is None:
        sglang_adapter_slots = serving_engine.get('adapter_slots')
    if sglang_adapter_slots is None:
        sglang_adapter_slots = serving_engine.get('sglang_adapter_slots')
    sglang_adapter_rank = info.get('sglang_adapter_rank')
    if sglang_adapter_rank is None:
        sglang_adapter_rank = serving_engine.get('adapter_rank')
    if sglang_adapter_rank is None:
        sglang_adapter_rank = serving_engine.get('sglang_adapter_rank')
    attested_sha = rl_binding.get('checkpoint_sha256') or native_state.get('checkpoint_sha256')
    attested = {
        'endpoint': base,
        'policy_id': info.get('policy_id') or attested_sha,
        'checkpoint_sha256': attested_sha,
        'architecture': native_state.get('architecture'),
        'tokenizer_fingerprint': native_state.get('tokenizer_fingerprint'),
        'embedding_weight_sha256': native_state.get('embedding_weight_sha256'),
        'capabilities': capabilities,
        'native_state_enabled': bool(native_state.get('enabled')),
        'serving_engine': serving_engine.get('engine'),
        'sglang_adapter_slots': None if sglang_adapter_slots is None else int(sglang_adapter_slots),
        'sglang_adapter_rank': None if sglang_adapter_rank is None else int(sglang_adapter_rank),
        'compile_site_url': t3_url if t3_health and t3_health.get('ok') else None,
        'compile_site_health': t3_health,
    }
    if checkpoint is not None or compile_mode is not None:
        verify_actor_for_compile(
            attested,
            checkpoint=checkpoint,
            compile_mode=compile_mode or 'auto',
            rank=rank,
            parameterization=parameterization,
            target_classes=target_classes,
            per_function=per_function,
            folder_rank=folder_rank,
            lambda_rank=lambda_rank,
        )
    return attested


def upload_release_to_actor(
    endpoint: str,
    release_dir: Path,
    *,
    put_bytes: Callable[[str, bytes], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Upload a tune.build / compile_release directory's .nnt artifacts and .nzs soft states (including their full
    cryptographic parent/optimizer dependency closure, in topological order) into a live actor's store via
    PUT /v1/neuralese/native-tensor-artifacts/<id> and /v1/neuralese/native-states/<id>."""
    from natlang_neuralese.model.native_artifact import decode_native_tensor_artifact, native_tensor_dependencies
    from natlang_neuralese.model.state_block import native_state_dependencies
    from natlang_neuralese.serve.store import decode_native_state

    release_dir = Path(release_dir)
    result_path = release_dir / 'result.json'
    if not result_path.is_file():
        raise FileNotFoundError(f'missing release result.json in {release_dir}')
    result = json.loads(result_path.read_text(encoding='utf-8'))
    base = endpoint.rstrip('/')
    uploader = put_bytes or (lambda url, raw: _http_put_bytes(url, raw))

    artifacts_dir = release_dir / 'artifacts'
    states_dir = release_dir / 'states'
    artifact_ids = [item['artifact'] for item in result.get('artifacts') or () if item.get('artifact')]
    soft_state_files = result.get('softStateFiles') or {}
    soft_state_ids = [item['state'] for item in result.get('softStates') or () if item.get('state')]

    def _resolve_path(ident: str) -> Path:
        if ident.startswith('nnt1_'):
            path = artifacts_dir / f'{ident}.nnt'
            if not path.is_file():
                raise FileNotFoundError(f'missing native tensor artifact wire file {path}')
            return path
        if ident.startswith('nzs1_'):
            rel_file = soft_state_files.get(ident) or f'states/{ident}.nzs'
            path = release_dir / rel_file
            if not path.is_file():
                alt = states_dir / f'{ident}.nzs'
                if alt.is_file():
                    return alt
                raise FileNotFoundError(f'missing soft state wire file {path}')
            return path
        raise ValueError(f'unsupported native store identifier {ident!r}')

    ordered: list[tuple[str, Path]] = []
    visited: set[str] = set()

    def _visit(ident: str) -> None:
        if ident in visited:
            return
        visited.add(ident)
        path = _resolve_path(ident)
        raw = path.read_bytes()
        deps: list[str] = []
        if ident.startswith('nnt1_'):
            decoded_res = decode_native_tensor_artifact(raw)
            decoded = decoded_res[0] if isinstance(decoded_res, tuple) else decoded_res
            for dep in native_tensor_dependencies(decoded):
                if isinstance(dep, str) and (dep.startswith('nnt1_') or dep.startswith('nzs1_')):
                    deps.append(dep)
            source_id = getattr(decoded, 'source_artifact_id', None)
            if isinstance(source_id, str) and (source_id.startswith('nnt1_') or source_id.startswith('nzs1_')):
                deps.append(source_id)
        elif ident.startswith('nzs1_'):
            decoded_res = decode_native_state(raw)
            block = decoded_res[0] if isinstance(decoded_res, tuple) else decoded_res
            for dep in native_state_dependencies(block):
                if isinstance(dep, str) and (dep.startswith('nnt1_') or dep.startswith('nzs1_')):
                    deps.append(dep)
        for dep in deps:
            _visit(dep)
        ordered.append((ident, path))

    for aid in artifact_ids:
        _visit(aid)
    for sid in soft_state_ids:
        _visit(sid)

    uploaded_artifacts: list[str] = []
    uploaded_states: list[str] = []
    for ident, path in ordered:
        if ident.startswith('nnt1_'):
            uploader(f'{base}/v1/neuralese/native-tensor-artifacts/{ident}', path.read_bytes())
            uploaded_artifacts.append(ident)
        elif ident.startswith('nzs1_'):
            uploader(f'{base}/v1/neuralese/native-states/{ident}', path.read_bytes())
            uploaded_states.append(ident)

    missing_uploads = [aid for aid in artifact_ids if aid not in uploaded_artifacts]
    if missing_uploads:
        raise RuntimeError(f'failed to upload required compiled artifacts to actor: {missing_uploads}')
    missing_states = [sid for sid in soft_state_ids if sid not in uploaded_states]
    if missing_states:
        raise RuntimeError(f'failed to upload required soft states to actor: {missing_states}')

    return {
        'release_dir': str(release_dir),
        'result_sha256': sha256_file_hex(result_path),
        'artifact_ids': artifact_ids,
        'uploaded_artifacts': uploaded_artifacts,
        'soft_states': list(result.get('softStates') or ()),
        'uploaded_states': uploaded_states,
    }


# --------------------------------------------------------------------------- Disjointness & spec loading


def _split_group(row: dict[str, Any]) -> str:
    return str((row.get('curriculum') or {}).get('split_group') or row['id'])


def _source_groups(row: dict[str, Any]) -> set[str]:
    groups = row.get('source_groups') or ()
    return {str(g) for g in groups if g}


def _row_ids_sha256(rows: list[dict[str, Any]]) -> str:
    return hashlib.sha256('\n'.join(sorted(str(r['id']) for r in rows)).encode('utf-8')).hexdigest()


def verify_disjoint_sets(
    program_id: str,
    train_cases: list[dict[str, Any]],
    held_cases: list[dict[str, Any]],
    cross_cases: list[dict[str, Any]],
) -> dict[str, Any]:
    """Fail closed if train, held, or cross-program cases share any task ID, split_group, or source_group."""
    train_ids = {str(r['id']) for r in train_cases}
    held_ids = {str(r['id']) for r in held_cases}
    cross_ids = {str(r['id']) for r in cross_cases}

    train_sgs = {_split_group(r) for r in train_cases}
    held_sgs = {_split_group(r) for r in held_cases}
    cross_sgs = {_split_group(r) for r in cross_cases}

    train_src = set().union(*(_source_groups(r) for r in train_cases)) if train_cases else set()
    held_src = set().union(*(_source_groups(r) for r in held_cases)) if held_cases else set()
    cross_src = set().union(*(_source_groups(r) for r in cross_cases)) if cross_cases else set()

    if train_ids & held_ids:
        raise ValueError(f'{program_id}: train/held task ID overlap: {sorted(train_ids & held_ids)[:5]}')
    if train_sgs & held_sgs:
        raise ValueError(f'{program_id}: train/held split_group overlap: {sorted(train_sgs & held_sgs)[:5]}')
    if train_src & held_src:
        raise ValueError(f'{program_id}: train/held source_group overlap: {sorted(train_src & held_src)[:5]}')
    if (train_ids | held_ids) & cross_ids:
        raise ValueError(f'{program_id}: cross-program task ID overlap: {sorted((train_ids | held_ids) & cross_ids)[:5]}')
    if (train_sgs | held_sgs) & cross_sgs:
        raise ValueError(f'{program_id}: cross-program split_group overlap')
    if (train_src | held_src) & cross_src:
        raise ValueError(f'{program_id}: cross-program source_group overlap')

    target_families = {str(r.get('family') or '') for r in [*train_cases, *held_cases]} - {''}
    cross_families = {str(r.get('family') or '') for r in cross_cases} - {''}
    if target_families & cross_families:
        raise ValueError(f'{program_id}: cross-program regression set shares family {sorted(target_families & cross_families)}')

    return {
        'program_id': program_id,
        'train_cases': len(train_cases),
        'held_cases': len(held_cases),
        'train_ids_sha256': _row_ids_sha256(train_cases),
        'held_ids_sha256': _row_ids_sha256(held_cases),
        'disjoint_verified': True,
    }


@dataclass
class ProgramSpec:
    program_id: str
    family: str
    train_cases: list[dict[str, Any]]
    held_cases: list[dict[str, Any]]
    train_episodes_path: Path | None = None
    train_rollouts_dir: Path | None = None
    site_id: str | None = None


def load_benchmark_spec(
    spec_path: Path,
    *,
    min_train_episodes: int = DEFAULT_MIN_TRAIN_EPISODES,
    max_train_episodes: int = DEFAULT_MAX_TRAIN_EPISODES,
) -> tuple[list[ProgramSpec], list[dict[str, Any]], dict[str, Any]]:
    """Load a benchmark spec JSON describing recurring programs (train + held) and cross-program regression cases."""
    spec_path = Path(spec_path).resolve()
    raw = json.loads(spec_path.read_text(encoding='utf-8'))
    base_dir = spec_path.parent

    def _resolve(val: str | None) -> Path | None:
        if not val:
            return None
        p = Path(val)
        return p if p.is_absolute() else (base_dir / p).resolve()

    def _load_cases(entry: Any) -> list[dict[str, Any]]:
        if isinstance(entry, list):
            return list(entry)
        if isinstance(entry, str):
            return list(read_jsonl(_resolve(entry)))
        raise ValueError(f'expected list or JSONL path for cases, got {type(entry).__name__}')

    cross_cases = _load_cases(raw.get('cross_program_cases') or [])
    if not cross_cases:
        raise ValueError(f'{spec_path}: cross_program_cases must be non-empty')

    programs: list[ProgramSpec] = []
    for item in raw.get('programs') or ():
        pid = str(item['program_id'])
        family = str(item.get('family') or pid)
        train_cases = _load_cases(item.get('train_cases') or [])
        held_cases = _load_cases(item.get('held_cases') or [])
        if not held_cases:
            raise ValueError(f'{pid}: held_cases must be non-empty')
        train_ep_path = _resolve(item.get('train_episodes'))
        train_roll_dir = _resolve(item.get('train_rollouts'))
        if not train_cases and train_ep_path is None and train_roll_dir is None:
            raise ValueError(f'{pid}: provide train_cases, train_episodes, or train_rollouts')
        if train_cases and not (min_train_episodes <= len(train_cases) <= max_train_episodes):
            if train_ep_path is None and train_roll_dir is None:
                raise ValueError(
                    f'{pid}: len(train_cases)={len(train_cases)} outside few-shot range '
                    f'[{min_train_episodes}, {max_train_episodes}]'
                )
        programs.append(
            ProgramSpec(
                program_id=pid,
                family=family,
                train_cases=train_cases,
                held_cases=held_cases,
                train_episodes_path=train_ep_path,
                train_rollouts_dir=train_roll_dir,
                site_id=item.get('site_id'),
            )
        )
    if not programs:
        raise ValueError(f'{spec_path}: programs must be non-empty')
    return programs, cross_cases, raw


# --------------------------------------------------------------------------- Token & episode metrics extraction


def _first_not_none(*values: Any) -> Any:
    for val in values:
        if val is not None:
            return val
    return None


def _turn_token_counts(turn: dict[str, Any]) -> tuple[int, int]:
    """Extract (prompt_tokens, completion_tokens) from one recorded episode turn or trajectory step."""
    usage = turn.get('usage') if isinstance(turn.get('usage'), dict) else {}
    resp = turn.get('response') if isinstance(turn.get('response'), dict) else {}
    resp_usage = resp.get('usage') if isinstance(resp.get('usage'), dict) else {}
    model_resp = turn.get('model_response') if isinstance(turn.get('model_response'), dict) else {}
    model_resp_usage = model_resp.get('usage') if isinstance(model_resp.get('usage'), dict) else {}
    sampling = (
        turn.get('sampling')
        if isinstance(turn.get('sampling'), dict)
        else model_resp.get('rl_sampling')
        if isinstance(model_resp.get('rl_sampling'), dict)
        else {}
    )

    prompt_tok = _first_not_none(
        usage.get('prompt_tokens'),
        model_resp_usage.get('prompt_tokens'),
        model_resp.get('prompt_tokens'),
        resp_usage.get('prompt_tokens'),
        resp.get('prompt_tokens'),
    )
    if prompt_tok is None and isinstance(sampling.get('prompt'), list):
        total = 0
        for seg in sampling['prompt']:
            if isinstance(seg, dict):
                if seg.get('kind') == 'tokens' and isinstance(seg.get('token_ids'), list):
                    total += len(seg['token_ids'])
                elif seg.get('kind') == 'native_state' and isinstance(seg.get('token_count'), int):
                    total += int(seg['token_count'])
        if total > 0:
            prompt_tok = total

    comp_tok = _first_not_none(
        usage.get('completion_tokens'),
        model_resp_usage.get('completion_tokens'),
        model_resp.get('completion_tokens'),
        resp_usage.get('completion_tokens'),
        resp.get('completion_tokens'),
    )
    if comp_tok is None and isinstance(sampling.get('samples'), list):
        comp_tok = len(sampling['samples'])

    return int(prompt_tok or 0), int(comp_tok or 0)


def _resolve_results_path(output: str | Path | None) -> Path | None:
    """Resolve an entry's ``output`` (direct results.jsonl(.zst) file or sample directory) via episode_files.present."""
    if not output:
        return None
    from natlang_neuralese.rl.episode_files import present

    path = Path(output)
    if path.is_dir():
        return present(path / 'results.jsonl')
    found = present(path)
    if found is not None:
        return found
    if path.name not in ('results.jsonl', 'results.jsonl.zst'):
        return present(path / 'results.jsonl')
    return None


def _read_results_jsonl(path: Path) -> list[dict[str, Any]]:
    """Read a raw or zstd-compacted results.jsonl file using episode_files.read_bytes."""
    from natlang_neuralese.rl.episode_files import read_bytes

    raw = read_bytes(path).decode('utf-8')
    return [json.loads(line) for line in raw.splitlines() if line.strip()]


def extract_episode_metrics(
    directory: Path,
    *,
    rewards: list[dict[str, Any]],
    queue_entries: list[dict[str, Any]],
    finishes: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Extract per-episode metrics (pass, calls, prompt_tokens, completion_tokens, seed) from a scored rollout dir."""
    by_pos = {(int(e['group']), int(e['sample'])): e for e in queue_entries}
    episodes: list[dict[str, Any]] = []
    for row in rewards:
        pos = (int(row['group']), int(row['sample']))
        entry = by_pos[pos]
        key = entry['key']
        finish = finishes.get(key) or {}
        efficiency = row.get('execution_efficiency') or {}

        # Read recorded turns from results.jsonl (raw or .zst) for exact prompt/completion token & call counts.
        prompt_tokens = 0
        completion_tokens_turns = 0
        turn_calls = 0
        results_path = _resolve_results_path(entry.get('output'))
        if results_path is not None:
            for rec in _read_results_jsonl(results_path):
                turns = rec.get('turns') or rec.get('trajectory') or ()
                for t in turns:
                    p_tok, c_tok = _turn_token_counts(t)
                    prompt_tokens += p_tok
                    completion_tokens_turns += c_tok
                    turn_calls += 1

        if prompt_tokens == 0 and finish.get('prompt_tokens') is not None:
            prompt_tokens = int(finish['prompt_tokens'])
        comp_tokens = (
            completion_tokens_turns
            if completion_tokens_turns > 0
            else int(finish['completion_tokens'])
            if finish.get('completion_tokens') is not None
            else 0
        )
        model_calls = (
            int(efficiency['model_calls'])
            if efficiency.get('model_calls') is not None
            else int(finish['model_calls'])
            if finish.get('model_calls') is not None
            else turn_calls
        )
        timed_out = bool(
            finish.get('status') == 'timeout' or finish.get('resource_limit_reason') == 'case_wall_budget'
        )
        infra_lost = row.get('outcome') == 'infrastructure_error'
        ran = key in finishes or row.get('reward') is not None
        reward = row.get('reward')
        episodes.append({
            'task_id': str(row['task_id']),
            'family': str(row.get('family') or ''),
            'sample': int(row['sample']),
            'key': key,
            'root_seed': entry.get('root_seed'),
            'outcome': row.get('outcome'),
            'reward': None if reward is None else float(reward),
            'passed': bool(reward == 1.0),
            'ran': bool(ran),
            'scored': reward is not None,
            'infra_lost': bool(infra_lost),
            'timed_out': timed_out,
            'call_count': model_calls,
            'prompt_tokens': prompt_tokens,
            'completion_tokens': comp_tokens,
            'elapsed_seconds': finish.get('elapsed_seconds'),
        })
    return episodes


def aggregate_episode_metrics(episodes: list[dict[str, Any]]) -> dict[str, Any]:
    """Aggregate pass rate, call count, prompt tokens, and completion tokens over an episode list."""
    counted = [ep for ep in episodes if ep.get('ran') and not ep.get('infra_lost')]
    scored = [ep for ep in counted if ep.get('scored')]
    n_counted = len(counted)
    successes = sum(1 for ep in counted if ep.get('passed'))
    total_calls = sum(int(ep.get('call_count') or 0) for ep in counted)
    total_prompt = sum(int(ep.get('prompt_tokens') or 0) for ep in counted)
    total_completion = sum(int(ep.get('completion_tokens') or 0) for ep in counted)
    return {
        'episodes': len(episodes),
        'counted': n_counted,
        'scored': len(scored),
        'infra_lost': sum(1 for ep in episodes if ep.get('infra_lost')),
        'timeouts': sum(1 for ep in episodes if ep.get('timed_out')),
        'successes': successes,
        'pass_rate': round(successes / n_counted, 4) if n_counted else None,
        'total_call_count': total_calls,
        'mean_call_count': round(total_calls / n_counted, 3) if n_counted else None,
        'total_prompt_tokens': total_prompt,
        'mean_prompt_tokens': round(total_prompt / n_counted, 1) if n_counted else None,
        'total_completion_tokens': total_completion,
        'mean_completion_tokens': round(total_completion / n_counted, 1) if n_counted else None,
    }


def paired_compare(
    before_episodes: list[dict[str, Any]],
    after_episodes: list[dict[str, Any]],
    *,
    resamples: int = 2000,
    seed: int = 0,
) -> dict[str, Any]:
    """Paired before-vs-after comparison over matched (task_id, sample) episodes (and matched seeds check)."""
    before_agg = aggregate_episode_metrics(before_episodes)
    after_agg = aggregate_episode_metrics(after_episodes)

    b_map = {(ep['task_id'], int(ep['sample'])): ep for ep in before_episodes}
    a_map = {(ep['task_id'], int(ep['sample'])): ep for ep in after_episodes}
    common_keys = sorted(set(b_map) & set(a_map))
    matched_seeds = True
    wins = losses = ties = 0
    task_deltas: dict[str, list[float]] = {}

    for key in common_keys:
        b_ep, a_ep = b_map[key], a_map[key]
        if b_ep.get('root_seed') != a_ep.get('root_seed'):
            matched_seeds = False
        if b_ep.get('infra_lost') or a_ep.get('infra_lost'):
            continue
        bp = 1.0 if b_ep.get('passed') else 0.0
        ap = 1.0 if a_ep.get('passed') else 0.0
        if ap > bp:
            wins += 1
        elif ap < bp:
            losses += 1
        else:
            ties += 1
        task_deltas.setdefault(key[0], []).append(ap - bp)

    per_task_means = [sum(vals) / len(vals) for _, vals in sorted(task_deltas.items()) if vals]
    ci_95 = None
    if per_task_means and resamples > 0:
        rng = random.Random(seed)
        n_t = len(per_task_means)
        boots = sorted(
            sum(per_task_means[rng.randrange(n_t)] for _ in range(n_t)) / n_t
            for _ in range(resamples)
        )
        ci_95 = [round(boots[int(0.025 * resamples)], 4), round(boots[min(resamples - 1, int(0.975 * resamples))], 4)]

    def _delta(after_v: float | None, before_v: float | None, digits: int = 4) -> float | None:
        if after_v is None or before_v is None:
            return None
        return round(after_v - before_v, digits)

    def _pct(after_v: float | None, before_v: float | None) -> float | None:
        if after_v is None or before_v is None or before_v == 0:
            return None
        return round(100.0 * (after_v - before_v) / before_v, 2)

    return {
        'before': before_agg,
        'after': after_agg,
        'paired_episodes': len(common_keys),
        'matched_seeds': matched_seeds,
        'paired_wins': wins,
        'paired_losses': losses,
        'paired_ties': ties,
        'delta_pass_rate': _delta(after_agg['pass_rate'], before_agg['pass_rate'], 4),
        'pass_rate_ci_95': ci_95,
        'delta_mean_call_count': _delta(after_agg['mean_call_count'], before_agg['mean_call_count'], 3),
        'delta_call_count_pct': _pct(after_agg['mean_call_count'], before_agg['mean_call_count']),
        'delta_mean_prompt_tokens': _delta(after_agg['mean_prompt_tokens'], before_agg['mean_prompt_tokens'], 1),
        'delta_prompt_tokens_pct': _pct(after_agg['mean_prompt_tokens'], before_agg['mean_prompt_tokens']),
        'delta_mean_completion_tokens': _delta(
            after_agg['mean_completion_tokens'], before_agg['mean_completion_tokens'], 1
        ),
        'delta_completion_tokens_pct': _pct(after_agg['mean_completion_tokens'], before_agg['mean_completion_tokens']),
    }


# --------------------------------------------------------------------------- Live episode execution (reusing task_rollouts + run_bonsai_queue)


def run_live_cases(
    cases: list[dict[str, Any]],
    out_dir: Path,
    *,
    endpoint: str,
    policy_sha: str,
    runtime: Path,
    samples: int = DEFAULT_SAMPLES,
    workers: int = DEFAULT_WORKERS,
    seed_base: int = DEFAULT_SEED_BASE,
    match_seeds_from: Path | None = None,
    case_seconds: int = DEFAULT_CASE_SECONDS,
    max_model_requests: int = DEFAULT_MAX_MODEL_REQUESTS,
    max_turns: int = DEFAULT_MAX_TURNS,
    context_tokens: int = DEFAULT_CONTEXT_TOKENS,
    top_p: float = DEFAULT_TOP_P,
    adapters: list[dict[str, Any]] | None = None,
    compile_site_url: str | None = None,
    prompt_states_dir: Path | None = None,
    program_weights_dir: Path | None = None,
    extra_env: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Run live execution of ``cases`` against ``endpoint`` using ``task_rollouts`` + ``run_bonsai_queue.py``."""
    from natlang_neuralese.rl import held_eval, task_rollouts

    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    sealed_path = out_dir / 'sealed-queue.jsonl'
    rewards_path = out_dir / 'rewards.jsonl'
    journal = out_dir / 'journal.jsonl'
    expected_eps = len(cases) * int(samples)
    if rewards_path.is_file() and sealed_path.is_file() and journal.is_file():
        existing_rewards = list(read_jsonl(rewards_path))
        existing_entries = list(read_jsonl(sealed_path))
        if len(existing_rewards) == expected_eps and len(existing_entries) == expected_eps:
            finishes = {row['key']: row for row in read_jsonl(journal) if row.get('event') == 'finish'}
            episodes = extract_episode_metrics(
                out_dir, rewards=existing_rewards, queue_entries=existing_entries, finishes=finishes
            )
            return {
                'dir': str(out_dir),
                'sealed_queue': str(sealed_path),
                'elapsed_seconds': 0.0,
                'reused_existing': True,
                'episodes': episodes,
                'summary': aggregate_episode_metrics(episodes),
            }

    cases_path = out_dir / 'cases.jsonl'
    cases_path.write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in cases), encoding='utf-8')

    prepare_group = max(2, int(samples))
    task_rollouts.prepare(
        SimpleNamespace(
            cases=cases_path,
            out=out_dir,
            rows=len(cases),
            offset=0,
            group=prepare_group,
            temperature=1.0,
            case_seconds=case_seconds,
            max_model_requests=max_model_requests,
            max_turns=max_turns,
            seed_base=seed_base,
            root_mode='student',
            match_seeds_from=Path(match_seeds_from) if match_seeds_from is not None else None,
            policy_checkpoint_sha256=policy_sha,
        )
    )
    entries = list(read_jsonl(out_dir / 'queue.jsonl'))
    if int(samples) < prepare_group:
        entries = [e for e in entries if int(e.get('sample', 0)) < int(samples)]
        (out_dir / 'queue.jsonl').write_text(
            ''.join(json.dumps(e, sort_keys=True) + '\n' for e in entries), encoding='utf-8'
        )
    for entry in entries:
        entry.update(prompt_rendering='full', context_tokens=context_tokens, rl_endpoint=endpoint.rstrip('/'))
    sealed_path.write_text(''.join(json.dumps(e, sort_keys=True) + '\n' for e in entries), encoding='utf-8')

    sampling_cfg = dict(rl_sampling_controls(top_p))
    if adapters:
        sampling_cfg['x_natlang_adapters'] = list(adapters)
    sampling_path = out_dir / 'sampling-config.json'
    sampling_path.write_text(json.dumps(sampling_cfg, indent=1) + '\n', encoding='utf-8')

    env = {**os.environ, 'NATLANG_MODEL_FACING': held_eval.series()['model_facing'], **(extra_env or {})}
    if compile_site_url:
        env['NATLANG_COMPILE_SITE_URL'] = compile_site_url.rstrip('/')
    else:
        env['NATLANG_COMPILE_SITE'] = '0'
        env.pop('NATLANG_COMPILE_SITE_URL', None)
    if prompt_states_dir is not None:
        env['NATLANG_NEURALESE_PROMPT_STATES'] = str(prompt_states_dir)
    else:
        env.pop('NATLANG_NEURALESE_PROMPT_STATES', None)
    if program_weights_dir is not None:
        env['NATLANG_PROGRAM_WEIGHTS'] = str(program_weights_dir)
    else:
        env.pop('NATLANG_PROGRAM_WEIGHTS', None)

    started = time.time()
    work_dir = out_dir / 'workers'
    work_dir.mkdir(exist_ok=True)
    stop = threading.Event()
    todo = list(entries)
    lock = threading.Lock()
    idx = [0]

    def _worker() -> None:
        while not stop.is_set():
            with lock:
                if idx[0] >= len(todo):
                    return
                entry = todo[idx[0]]
                idx[0] += 1
            key = entry['key']
            qfile = work_dir / f'{key}.queue.jsonl'
            jfile = work_dir / f'{key}.journal.jsonl'
            jfile.unlink(missing_ok=True)
            qfile.write_text(json.dumps(entry, sort_keys=True) + '\n', encoding='utf-8')
            cmd = [
                sys.executable,
                str(REPO / 'scripts/run_bonsai_queue.py'),
                str(qfile),
                str(jfile),
                '--runtime',
                str(runtime),
                '--server',
                endpoint.rstrip('/'),
                '--chat-completions-url',
                endpoint.rstrip('/') + '/v1/chat/completions',
                '--model-id',
                'natlang-rl',
                '--model-concurrency',
                '1',
                '--chat-request-config',
                str(sampling_path),
                *(['--program-weights', str(program_weights_dir)] if program_weights_dir is not None else []),
                '--neuralese-server',
            ]
            with (work_dir / f'{key}.log').open('a', encoding='utf-8') as log_f:
                subprocess.run(cmd, cwd=REPO, env=env, stdout=log_f, stderr=subprocess.STDOUT, check=False)

    threads = [threading.Thread(target=_worker, daemon=True) for _ in range(max(1, min(workers, len(todo))))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    journal = out_dir / 'journal.jsonl'
    with journal.open('w', encoding='utf-8') as merged:
        for p in sorted(work_dir.glob('*.journal.jsonl')):
            merged.write(p.read_text(encoding='utf-8'))

    task_rollouts.score(out_dir)
    rewards = list(read_jsonl(out_dir / 'rewards.jsonl'))
    finishes = {row['key']: row for row in read_jsonl(journal) if row.get('event') == 'finish'}
    episodes = extract_episode_metrics(out_dir, rewards=rewards, queue_entries=entries, finishes=finishes)
    return {
        'dir': str(out_dir),
        'sealed_queue': str(sealed_path),
        'elapsed_seconds': round(time.time() - started, 2),
        'episodes': episodes,
        'summary': aggregate_episode_metrics(episodes),
    }


# --------------------------------------------------------------------------- Few-shot compile (KB overlay + soft prompt + LoRA)


def _extract_site_header_from_turns(turns: list[dict[str, Any]]) -> tuple[str | None, list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract the rendered site header, opening messages, and tools from verified native train turns."""
    from natlang_neuralese.compiler.compiled_site import site_header

    for turn in turns:
        messages = turn.get('messages') or turn.get('context') or []
        if not isinstance(messages, list):
            continue
        header = site_header(messages)
        if header:
            tools = turn.get('tools') if isinstance(turn.get('tools'), list) else []
            return header, messages, tools
    return None, [], []


def _summarize_verified_episode(task_id: str, turns: list[dict[str, Any]], *, max_chars: int = 800) -> str:
    """Build a compact verified support trace summary from one native train episode for KB conditioning."""
    parts = [f'Verified trace for {task_id} ({len(turns)} turns):']
    for idx, turn in enumerate(turns[:6]):
        resp = (
            turn.get('target') if isinstance(turn.get('target'), dict)
            else turn.get('response') if isinstance(turn.get('response'), dict)
            else {}
        )
        calls = resp.get('tool_calls') or turn.get('tool_calls') or ()
        if calls:
            names = [
                str((c.get('function') or {}).get('name') or c.get('name') or 'tool')
                for c in calls if isinstance(c, dict)
            ]
            parts.append(f'turn {idx + 1}: called {", ".join(names)}')
        else:
            content = str(resp.get('content') or turn.get('content') or '').strip()
            if content:
                parts.append(f'turn {idx + 1}: {content[:160]}')
    summary = ' | '.join(parts)
    return summary[:max_chars]


def load_train_episodes_for_program(
    spec: ProgramSpec,
    *,
    work_dir: Path,
    live_runner: Callable[..., dict[str, Any]],
    min_episodes: int,
    max_episodes: int,
    train_samples: int = DEFAULT_TRAIN_SAMPLES,
) -> list[dict[str, Any]]:
    """Load K=3..10 verified native train episodes for ``spec`` (from file/dir or live on-policy collection)."""
    import program_tune

    if int(train_samples) < 1:
        raise ValueError(f'train_samples must be >= 1, got {train_samples}')
    episodes: list[dict[str, Any]] = []
    if spec.train_episodes_path is not None:
        raw_eps = list(read_jsonl(spec.train_episodes_path))
        for idx, ep in enumerate(raw_eps):
            if ep.get('verified', True) is False or ep.get('reward') == 0.0:
                continue
            tid = str(ep.get('task_id') or ep.get('id') or f'{spec.program_id}-ep{idx}')
            key = str(ep.get('key') or f'sample:{tid}#ep{idx}')
            turns = list(ep.get('turns') or ep.get('trajectory') or ())
            if turns:
                episodes.append({'task_id': tid, 'key': key, 'turns': turns})
    elif spec.train_rollouts_dir is not None:
        for key, tid, _, turns in program_tune.sampled_episodes(spec.train_rollouts_dir):
            episodes.append({'task_id': tid, 'key': key, 'turns': list(turns)})
    else:
        collect_dir = work_dir / 'train_collect'
        live_runner(spec.train_cases, collect_dir, samples=int(train_samples), match_seeds_from=None)
        for key, tid, _, turns in program_tune.sampled_episodes(collect_dir):
            episodes.append({'task_id': tid, 'key': key, 'turns': list(turns)})

    if len(episodes) > max_episodes:
        episodes = episodes[:max_episodes]
    if len(episodes) < min_episodes:
        raise ValueError(
            f'{spec.program_id}: only {len(episodes)} verified train episodes (< min {min_train_label(min_episodes)})'
        )
    return episodes


def min_train_label(n: int) -> int:
    return int(n)


@contextmanager
def _sglang_release_for_compile(
    sglang_url: str | None,
    release_tags: str | list[str] | tuple[str, ...] | None = 'kv_cache,weights,cuda_graph',
    *,
    http_json: Callable[..., dict[str, Any]] = _http_json,
    model_path: str | None = None,
    timeout: float = 180.0,
):
    """Temporarily release a local SGLang engine's GPU/RAM occupation during ``tune.build`` on unified-memory hosts."""
    if not sglang_url:
        yield {'released': False, 'tags': []}
        return
    if isinstance(release_tags, str):
        tags = [t.strip() for t in release_tags.split(',') if t.strip()]
    else:
        tags = [str(t).strip() for t in (release_tags or ()) if str(t).strip()]
    if not tags:
        yield {'released': False, 'tags': []}
        return
    base = sglang_url.rstrip('/')
    resolved_model_path = model_path
    if 'weights' in tags and not resolved_model_path:
        info = http_json(f'{base}/get_model_info', method='GET', timeout=min(timeout, 30.0))
        resolved_model_path = str(info.get('model_path') or '').strip() or None
        if not resolved_model_path:
            raise RuntimeError(f'SGLang {base}/get_model_info did not return model_path required to reload weights')
    http_json(f'{base}/pause_generation', method='POST', payload={'mode': 'retract'}, timeout=timeout)
    try:
        http_json(f'{base}/release_memory_occupation', method='POST', payload={'tags': tags}, timeout=timeout)
    except Exception:
        http_json(f'{base}/continue_generation', method='POST', payload={}, timeout=timeout)
        raise
    try:
        yield {'released': True, 'tags': tags, 'model_path': resolved_model_path}
    finally:
        try:
            http_json(f'{base}/resume_memory_occupation', method='POST', payload={'tags': tags}, timeout=timeout)
            if 'weights' in tags and resolved_model_path:
                upd = http_json(
                    f'{base}/update_weights_from_disk',
                    method='POST',
                    payload={'model_path': resolved_model_path, 'flush_cache': True},
                    timeout=timeout,
                )
                if not upd.get('success', False):
                    raise RuntimeError(f'SGLang weight reload after compile failed: {json.dumps(upd)[:400]}')
        finally:
            http_json(f'{base}/continue_generation', method='POST', payload={}, timeout=timeout)


def compile_program_fewshot(
    spec: ProgramSpec,
    train_episodes: list[dict[str, Any]],
    *,
    work_dir: Path,
    actor_info: dict[str, Any],
    compile_mode: str = 'auto',
    checkpoint: Path | None = None,
    base_model: Path | None = None,
    parameterization: str = DEFAULT_PARAMETERIZATION,
    target_classes: str | list[str] | None = DEFAULT_TARGET_CLASSES,
    anchor_kl: float = DEFAULT_ANCHOR_KL,
    prox_lambda: float = DEFAULT_PROX_LAMBDA,
    episode_balanced: bool = DEFAULT_EPISODE_BALANCED,
    query_gate: bool = DEFAULT_QUERY_GATE,
    min_query_gain: float = DEFAULT_MIN_QUERY_GAIN,
    level_lr_scale: float = DEFAULT_LEVEL_LR_SCALE,
    per_function: bool = DEFAULT_PER_FUNCTION,
    folder_rank: int = DEFAULT_FOLDER_RANK,
    lambda_rank: int = DEFAULT_LAMBDA_RANK,
    rank: int = 8,
    lr: float = 5e-5,
    steps: int = 16,
    batch_rows: int = 4,
    adapter_scale: float = 1.0,
    device: str = 'cuda',
    dtype: str = 'bfloat16',
    http_json: Callable[..., dict[str, Any]] = _http_json,
    upload_release: Callable[[str, Path], dict[str, Any]] = upload_release_to_actor,
    run_tune_build: Callable[[Path, Path], dict[str, Any]] | None = None,
    actor_verified: bool = False,
    sglang_url: str | None = None,
    sglang_release_tags: str | list[str] | tuple[str, ...] | None = 'kv_cache,weights,cuda_graph',
) -> dict[str, Any]:
    """Few-shot compile one program's local KB overlay + soft prompt + inference-time LoRA adapter from K train traces.

    Reuses:
      - ``program_tune.episode_turns`` + ``program_tune.manifest`` / ``hierarchical_manifest`` +
        ``natlang_neuralese.tune.build`` (softStates=True),
      - live T3 ``CompiledSiteService`` endpoints (``/v1/natlang/compile-site/support/record`` + ``/v1/natlang/compile-site``),
      - live actor store upload (``upload_release_to_actor``).
    """
    import program_tune

    if not actor_verified:
        verify_actor_for_compile(
            actor_info,
            checkpoint=checkpoint,
            compile_mode=compile_mode,
            rank=rank,
            parameterization=parameterization,
            target_classes=target_classes,
            per_function=per_function,
            folder_rank=folder_rank,
            lambda_rank=lambda_rank,
        )
    work_dir = Path(work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    held_ids = sorted({str(r['id']) for r in spec.held_cases})
    held_source_groups = sorted(set().union(*(_source_groups(r) for r in spec.held_cases)) if spec.held_cases else set())

    # 1. Extract verified tune rows (reusing program_tune.episode_turns) + compact support traces for KB overlay.
    tune_rows: list[dict[str, Any]] = []
    support_records: list[dict[str, Any]] = []
    all_raw_turns: list[dict[str, Any]] = []
    for ep in train_episodes:
        made, _ = program_tune.episode_turns(ep['task_id'], ep['key'], ep['turns'], per_function=per_function)
        tune_rows.extend(made)
        all_raw_turns.extend(ep['turns'])
        summary = _summarize_verified_episode(ep['task_id'], ep['turns'])
        support_records.append({
            'program_id': spec.program_id,
            'family': spec.family,
            'site_id': spec.site_id or spec.family,
            'task_id': ep['task_id'],
            'episode_key': ep['key'],
            'lesson_text': summary,
            'turns': len(ep['turns']),
        })

    rows_path = work_dir / 'rows.jsonl'
    rows_path.write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in tune_rows), encoding='utf-8')
    kb_overlay_path = work_dir / 'kb_overlay.jsonl'
    kb_overlay_path.write_text(
        ''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in support_records),
        encoding='utf-8',
    )

    header, header_messages, header_tools = _extract_site_header_from_turns(tune_rows or all_raw_turns)
    site_id = spec.site_id or spec.family
    t3_url = actor_info.get('compile_site_url')

    resolved_mode = compile_mode
    if resolved_mode == 'auto':
        if t3_url and checkpoint is not None:
            resolved_mode = 'both'
        elif t3_url:
            resolved_mode = 't3'
        elif checkpoint is not None:
            resolved_mode = 'tune'
        else:
            raise ValueError(
                f'{spec.program_id}: compile_mode=auto requires either a live T3 compile-site endpoint '
                'or --checkpoint for tune.build'
            )

    kb_receipts: list[dict[str, Any]] = []
    t3_compiled: dict[str, Any] | None = None
    tune_compiled: dict[str, Any] | None = None
    attached_adapters: list[dict[str, Any]] = []
    attached_soft_states: list[dict[str, Any]] = []
    use_compile_site_url: str | None = None

    # 2. Local KB overlay + Mode-P T3 live compilation (soft:instructions + xs adapter + support traces).
    if resolved_mode in ('t3', 'both'):
        if not t3_url:
            raise ValueError(f'{spec.program_id}: compile_mode={resolved_mode} requires a live T3 compile-site URL')
        support_traces = [rec['lesson_text'] for rec in support_records]
        if (actor_info.get('compile_site_health') or {}).get('supportsRecordSupport', True):
            for rec in support_records:
                try:
                    resp = http_json(
                        f'{t3_url}/v1/natlang/compile-site/support/record',
                        method='POST',
                        payload={
                            'siteId': site_id,
                            'taskId': rec['task_id'],
                            'lessonText': rec['lesson_text'],
                            'verifiedResult': rec['lesson_text'],
                            'scopes': [f'program:{spec.program_id}', f'family:{spec.family}'],
                        },
                    )
                    kb_receipts.append({'task_id': rec['task_id'], 'recorded': True, 'response': resp})
                except (urllib.error.URLError, OSError, ValueError) as err:
                    kb_receipts.append({'task_id': rec['task_id'], 'recorded': False, 'error': str(err)[:200]})
        if header:
            t3_compiled = http_json(
                f'{t3_url}/v1/natlang/compile-site',
                method='POST',
                payload={
                    'siteId': site_id,
                    'resolvedHeaderText': header,
                    'messages': header_messages,
                    'tools': header_tools,
                    'supportTraces': support_traces,
                    'excludeTasks': held_ids,
                    'excludeSourceGroups': held_source_groups,
                    'scopes': [f'program:{spec.program_id}', f'family:{spec.family}', 'natlang:global'],
                },
            )
            if t3_compiled.get('adapterId'):
                attached_adapters.append({'id': t3_compiled['adapterId'], 'scale': float(adapter_scale)})
            if t3_compiled.get('nativeStateId'):
                attached_soft_states.append({
                    'kind': 'instructions',
                    'source': 't3-compile-site',
                    'state': t3_compiled['nativeStateId'],
                })
        use_compile_site_url = t3_url

    # 3. Few-shot tune.build (soft instruction prompt state + inference-time LoRA adapter).
    if resolved_mode in ('tune', 'both'):
        if checkpoint is None:
            raise ValueError(f'{spec.program_id}: compile_mode={resolved_mode} requires --checkpoint')
        if not tune_rows:
            raise ValueError(f'{spec.program_id}: no verified tune rows extracted from {len(train_episodes)} train episodes')
        fit_dir = work_dir / 'tune'
        fit_dir.mkdir(parents=True, exist_ok=True)
        policy_sha = actor_info.get('checkpoint_sha256') or sha256_file_hex(checkpoint)
        # Bound epochs to avoid memorizing few-shot support traces (mirrors program_tune.plan).
        bounded_steps = max(1, min(int(steps), max(1, math.ceil(3.0 * len(tune_rows) / max(1, int(batch_rows))))))
        if parameterization not in ('native-subspace', 'free-lora', 'soft-only'):
            raise ValueError(f'unsupported parameterization {parameterization!r}')
        recipe_param = 'native-subspace' if parameterization == 'soft-only' else parameterization
        if per_function:
            plan_manifest = program_tune.hierarchical_manifest(
                spec.family, {'checkpoint_sha256': policy_sha}, tune_rows
            )
        else:
            plan_manifest = program_tune.manifest(spec.family, {'checkpoint_sha256': policy_sha})
        tree_nodes = plan_manifest.get('tree') or ()
        has_folder = any(node.get('level') == 'folder' for node in tree_nodes)
        has_lambda = any(node.get('level') == 'lambda' for node in tree_nodes)
        is_hierarchical = bool(
            per_function and (len(plan_manifest.get('bindings') or ()) > 1 or has_folder or has_lambda)
        )
        if is_hierarchical and float(adapter_scale) != 1.0:
            plan_manifest['scales'] = {node['id']: float(adapter_scale) for node in tree_nodes}
        tree_rank = 0 if parameterization == 'soft-only' else int(rank)
        eff_folder_rank = 0 if (parameterization == 'soft-only' or not is_hierarchical or not has_folder) else int(folder_rank)
        eff_lambda_rank = 0 if (parameterization == 'soft-only' or not is_hierarchical or not has_lambda) else int(lambda_rank)
        parsed_targets = _parse_target_classes(target_classes)
        recipe_body: dict[str, Any] = {
            'parameterization': recipe_param,
            'ranks': {'tree': tree_rank, 'folder': eff_folder_rank, 'lambda': eff_lambda_rank},
            'level_lr_scale': {'tree': float(level_lr_scale), 'folder': 0.5, 'lambda': 1.0},
            'depth_penalty': {'tree': 1e-3, 'folder': 1e-3, 'lambda': 1e-3},
            'optimizer': {'name': 'adam', 'learning_rate': float(lr)},
            'batch_rows': int(batch_rows),
            'prompt_weight': 0.0,
            'seed': 0,
            'steps': bounded_steps,
            'anchor_kl': float(anchor_kl),
            'prox_lambda': float(prox_lambda),
            'episode_balanced': bool(episode_balanced),
            'query_gate': bool(query_gate),
            'min_query_gain': float(min_query_gain),
        }
        if parsed_targets is not None:
            recipe_body['target_classes'] = parsed_targets
        plan_body = {
            'manifest': plan_manifest,
            'engine': {
                'checkpoint': str(Path(checkpoint).resolve()),
                **({'base': str(Path(base_model).resolve())} if base_model is not None else {}),
                'device': device,
                'dtype': dtype,
            },
            'student': {'checkpoint': str(Path(checkpoint).resolve())},
            'rows': str(rows_path.resolve()),
            'softStates': True,
            'fewshot_parameterization': parameterization,
            'recipe': recipe_body,
            'exports': [],
            'label': f'fewshot:{spec.program_id}',
        }
        plan_path = fit_dir / 'plan.json'
        plan_path.write_text(json.dumps(plan_body, indent=1) + '\n', encoding='utf-8')
        build_out = fit_dir / 'build'
        if run_tune_build is not None:
            with _sglang_release_for_compile(sglang_url, sglang_release_tags, http_json=http_json):
                build_result = run_tune_build(plan_path, build_out)
        elif (build_out / 'result.json').is_file():
            build_result = json.loads((build_out / 'result.json').read_text(encoding='utf-8'))
        else:
            cmd = [
                sys.executable,
                '-m',
                'natlang_neuralese.tune.build',
                '--plan',
                str(plan_path),
                '--out',
                str(build_out),
            ]
            with _sglang_release_for_compile(sglang_url, sglang_release_tags, http_json=http_json):
                res = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, check=False)
            if res.returncode != 0:
                raise RuntimeError(
                    f'tune.build failed for {spec.program_id} (rc={res.returncode}): {res.stderr[-600:]}'
                )
            build_result = json.loads((build_out / 'result.json').read_text(encoding='utf-8'))

        qg_info = (build_result.get('receipt') or {}).get('query_gate')
        tune_accepted = build_result.get('accepted')
        if tune_accepted is None and isinstance(qg_info, dict) and 'accepted' in qg_info:
            tune_accepted = bool(qg_info['accepted'])

        tune_meta = {
            'plan': str(plan_path),
            'build_dir': str(build_out),
            'steps': bounded_steps,
            'parameterization': parameterization,
            'target_classes': parsed_targets,
            'anchor_kl': float(anchor_kl),
            'prox_lambda': float(prox_lambda),
            'episode_balanced': bool(episode_balanced),
            'query_gate': bool(query_gate),
            'min_query_gain': float(min_query_gain),
            'level_lr_scale': float(level_lr_scale),
            'per_function': bool(per_function),
            'hierarchical': bool(is_hierarchical),
            'folder_rank': int(eff_folder_rank),
            'lambda_rank': int(eff_lambda_rank),
            'bindings': [b['id'] for b in plan_manifest.get('bindings') or ()],
            'result_schema': build_result.get('schema'),
            **({'query_gate_summary': qg_info} if qg_info is not None else {}),
        }
        if tune_accepted is False:
            tune_compiled = {
                **tune_meta,
                'accepted': False,
                'rejected_reason': 'query_gate_rejected',
                'upload': None,
            }
        else:
            upload_info = upload_release(actor_info['endpoint'], build_out)
            # Hierarchical releases route per-call [tree, folder..., lambda] stacks and per-function soft states
            # through ts-host WeightBinding (--program-weights) rather than global x_natlang_adapters.
            if not is_hierarchical:
                for aid in upload_info['artifact_ids']:
                    if not any(a['id'] == aid for a in attached_adapters):
                        attached_adapters.append({'id': aid, 'scale': float(adapter_scale)})
            for st in upload_info['soft_states']:
                attached_soft_states.append({'source': 'tune.build', **st})
            tune_compiled = {
                **tune_meta,
                'accepted': True if tune_accepted is None else bool(tune_accepted),
                'upload': upload_info,
            }

    return {
        'program_id': spec.program_id,
        'family': spec.family,
        'site_id': site_id,
        'compile_mode': resolved_mode,
        'train_episodes': len(train_episodes),
        'train_task_ids': [ep['task_id'] for ep in train_episodes],
        'tune_rows': len(tune_rows),
        'kb_overlay': {
            'path': str(kb_overlay_path),
            'sha256': sha256_file_hex(kb_overlay_path),
            'records': len(support_records),
            'live_receipts': kb_receipts,
        },
        't3_compile': t3_compiled,
        'tune_compile': tune_compiled,
        'attached_adapters': attached_adapters,
        'attached_soft_states': attached_soft_states,
        'compile_site_url': use_compile_site_url,
    }


# --------------------------------------------------------------------------- End-to-end 3-step benchmark loop


def run_benchmark(
    *,
    programs: list[ProgramSpec],
    cross_cases: list[dict[str, Any]],
    endpoint: str,
    out_dir: Path,
    runtime: Path = REPO / 'ts-host',
    compile_mode: str = 'auto',
    compile_site_url: str | None = None,
    checkpoint: Path | None = None,
    base_model: Path | None = None,
    samples: int = DEFAULT_SAMPLES,
    train_samples: int = DEFAULT_TRAIN_SAMPLES,
    workers: int = DEFAULT_WORKERS,
    seed_base: int = DEFAULT_SEED_BASE,
    min_train_episodes: int = DEFAULT_MIN_TRAIN_EPISODES,
    max_train_episodes: int = DEFAULT_MAX_TRAIN_EPISODES,
    parameterization: str = DEFAULT_PARAMETERIZATION,
    target_classes: str | list[str] | None = DEFAULT_TARGET_CLASSES,
    anchor_kl: float = DEFAULT_ANCHOR_KL,
    prox_lambda: float = DEFAULT_PROX_LAMBDA,
    episode_balanced: bool = DEFAULT_EPISODE_BALANCED,
    query_gate: bool = DEFAULT_QUERY_GATE,
    min_query_gain: float = DEFAULT_MIN_QUERY_GAIN,
    level_lr_scale: float = DEFAULT_LEVEL_LR_SCALE,
    per_function: bool = DEFAULT_PER_FUNCTION,
    folder_rank: int = DEFAULT_FOLDER_RANK,
    lambda_rank: int = DEFAULT_LAMBDA_RANK,
    rank: int = 8,
    lr: float = 5e-5,
    steps: int = 16,
    batch_rows: int = 4,
    adapter_scale: float = 1.0,
    device: str = 'cuda',
    dtype: str = 'bfloat16',
    case_seconds: int = DEFAULT_CASE_SECONDS,
    max_model_requests: int = DEFAULT_MAX_MODEL_REQUESTS,
    max_turns: int = DEFAULT_MAX_TURNS,
    context_tokens: int = DEFAULT_CONTEXT_TOKENS,
    top_p: float = DEFAULT_TOP_P,
    sglang_url: str | None = None,
    sglang_release_tags: str | list[str] | tuple[str, ...] | None = 'kv_cache,weights,cuda_graph',
    # Injectable hooks for deterministic mocked-actor testing
    actor_attester: Callable[..., dict[str, Any]] = attest_actor,
    case_runner: Callable[..., dict[str, Any]] | None = None,
    http_json: Callable[..., dict[str, Any]] = _http_json,
    upload_release: Callable[[str, Path], dict[str, Any]] = upload_release_to_actor,
    run_tune_build: Callable[[Path, Path], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Execute the full 3-step few-shot live per-program compiler benchmark and write ``receipt.json``."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    started = time.time()

    # Verify strict train/held/cross-program disjointness before running a single episode.
    if int(train_samples) < 1:
        raise ValueError(f'train_samples must be >= 1, got {train_samples}')
    disjoint_checks = [
        verify_disjoint_sets(spec.program_id, spec.train_cases, spec.held_cases, cross_cases)
        for spec in programs
    ]
    actor_info = actor_attester(endpoint, compile_site_url=compile_site_url)
    actor_attestation = verify_actor_for_compile(
        actor_info,
        checkpoint=checkpoint,
        compile_mode=compile_mode,
        rank=rank,
        parameterization=parameterization,
        target_classes=target_classes,
        per_function=per_function,
        folder_rank=folder_rank,
        lambda_rank=lambda_rank,
    )
    policy_sha = str(actor_info.get('checkpoint_sha256') or actor_info.get('policy_id') or '0' * 64)

    def _run_cases(
        cases: list[dict[str, Any]],
        run_dir: Path,
        *,
        run_samples: int = samples,
        match_seeds_from: Path | None = None,
        adapters: list[dict[str, Any]] | None = None,
        run_compile_site_url: str | None = None,
        prompt_states_dir: Path | None = None,
        program_weights_dir: Path | None = None,
        arm: str = 'baseline',
        program_id: str = 'cross',
    ) -> dict[str, Any]:
        if case_runner is not None:
            return case_runner(
                cases,
                run_dir,
                endpoint=endpoint,
                policy_sha=policy_sha,
                samples=run_samples,
                seed_base=seed_base,
                match_seeds_from=match_seeds_from,
                adapters=adapters,
                compile_site_url=run_compile_site_url,
                prompt_states_dir=prompt_states_dir,
                program_weights_dir=program_weights_dir,
                arm=arm,
                program_id=program_id,
            )
        return run_live_cases(
            cases,
            run_dir,
            endpoint=endpoint,
            policy_sha=policy_sha,
            runtime=runtime,
            samples=run_samples,
            workers=workers,
            seed_base=seed_base,
            match_seeds_from=match_seeds_from,
            case_seconds=case_seconds,
            max_model_requests=max_model_requests,
            max_turns=max_turns,
            context_tokens=context_tokens,
            top_p=top_p,
            adapters=adapters,
            compile_site_url=run_compile_site_url,
            prompt_states_dir=prompt_states_dir,
            program_weights_dir=program_weights_dir,
        )

    # Step 1: Baseline live eval on each target program's held cases + cross-program regression set.
    baseline_programs: dict[str, dict[str, Any]] = {}
    for spec in programs:
        baseline_programs[spec.program_id] = _run_cases(
            spec.held_cases,
            out_dir / 'baseline' / spec.program_id,
            arm='baseline',
            program_id=spec.program_id,
        )
    baseline_cross = _run_cases(
        cross_cases,
        out_dir / 'baseline' / 'cross_program',
        arm='baseline',
        program_id='cross_program',
    )

    # Step 2: Few-shot compile per program from ONLY K=3..10 native train episodes.
    compiled_artifacts: dict[str, dict[str, Any]] = {}
    for spec in programs:
        prog_compile_dir = out_dir / 'compile' / spec.program_id
        try:
            train_eps = load_train_episodes_for_program(
                spec,
                work_dir=prog_compile_dir,
                live_runner=lambda cs, d, samples=train_samples, match_seeds_from=None, pid=spec.program_id: _run_cases(
                    cs, d, run_samples=samples, match_seeds_from=match_seeds_from, arm='train_collect', program_id=pid
                ),
                min_episodes=min_train_episodes,
                max_episodes=max_train_episodes,
                train_samples=train_samples,
            )
        except ValueError as exc:
            if 'verified train episodes' in str(exc):
                compiled_artifacts[spec.program_id] = {
                    'program_id': spec.program_id,
                    'family': spec.family,
                    'skipped': True,
                    'skip_reason': str(exc),
                    'attached_adapters': [],
                    'attached_soft_states': [],
                    'compile_site_url': None,
                }
                continue
            raise
        compiled_artifacts[spec.program_id] = compile_program_fewshot(
            spec,
            train_eps,
            work_dir=prog_compile_dir,
            actor_info=actor_info,
            compile_mode=compile_mode,
            checkpoint=checkpoint,
            base_model=base_model,
            parameterization=parameterization,
            target_classes=target_classes,
            anchor_kl=anchor_kl,
            prox_lambda=prox_lambda,
            episode_balanced=episode_balanced,
            query_gate=query_gate,
            min_query_gain=min_query_gain,
            level_lr_scale=level_lr_scale,
            per_function=per_function,
            folder_rank=folder_rank,
            lambda_rank=lambda_rank,
            rank=rank,
            lr=lr,
            steps=steps,
            batch_rows=batch_rows,
            adapter_scale=adapter_scale,
            device=device,
            dtype=dtype,
            http_json=http_json,
            upload_release=upload_release,
            run_tune_build=run_tune_build,
            actor_verified=True,
            sglang_url=sglang_url,
            sglang_release_tags=sglang_release_tags,
        )

    # Step 3: Compiled live eval (matched seeds!) on held test cases + cross-program regression set.
    after_programs: dict[str, dict[str, Any]] = {}
    program_reports: dict[str, dict[str, Any]] = {}
    all_before_target_eps: list[dict[str, Any]] = []
    all_after_target_eps: list[dict[str, Any]] = []
    any_compile_site_url = None

    for spec in programs:
        art = compiled_artifacts[spec.program_id]
        base_run = baseline_programs[spec.program_id]
        if art.get('skipped'):
            program_reports[spec.program_id] = {
                'program_id': spec.program_id,
                'family': spec.family,
                'compile': art,
                'comparison': None,
                'baseline_episodes': base_run['episodes'],
                'compiled_episodes': [],
            }
            continue
        if art.get('compile_site_url'):
            any_compile_site_url = art['compile_site_url']
        match_from = Path(base_run['dir']) if base_run.get('dir') else None
        prompt_states_dir = None
        program_weights_dir = None
        tune_compile = art.get('tune_compile') or {}
        tune_build_dir = tune_compile.get('build_dir')
        if tune_compile.get('accepted', True) and tune_build_dir and Path(tune_build_dir).is_dir():
            tune_softs = [s for s in art.get('attached_soft_states') or () if s.get('source') == 'tune.build']
            if any(str(s.get('binding') or '').startswith('prompt:') for s in tune_softs):
                prompt_states_dir = Path(tune_build_dir)
            if tune_compile.get('hierarchical') or any(not str(s.get('binding') or '').startswith('prompt:') for s in tune_softs):
                program_weights_dir = Path(tune_build_dir)
        after_run = _run_cases(
            spec.held_cases,
            out_dir / 'compiled' / spec.program_id,
            match_seeds_from=match_from,
            adapters=art['attached_adapters'] or None,
            run_compile_site_url=art.get('compile_site_url'),
            prompt_states_dir=prompt_states_dir,
            program_weights_dir=program_weights_dir,
            arm='compiled',
            program_id=spec.program_id,
        )
        after_programs[spec.program_id] = after_run
        cmp_res = paired_compare(base_run['episodes'], after_run['episodes'])
        program_reports[spec.program_id] = {
            'program_id': spec.program_id,
            'family': spec.family,
            'compile': art,
            'comparison': cmp_res,
            'baseline_episodes': base_run['episodes'],
            'compiled_episodes': after_run['episodes'],
        }
        all_before_target_eps.extend(base_run['episodes'])
        all_after_target_eps.extend(after_run['episodes'])

    # Cross-program regression check: matched seeds, NO target-program adapters attached (T3 URL kept if live so
    # zero cross-program KB/site leakage is directly verified!).
    cross_match = Path(baseline_cross['dir']) if baseline_cross.get('dir') else None
    after_cross = _run_cases(
        cross_cases,
        out_dir / 'compiled' / 'cross_program',
        match_seeds_from=cross_match,
        adapters=None,
        run_compile_site_url=any_compile_site_url,
        arm='compiled_cross',
        program_id='cross_program',
    )
    cross_cmp = paired_compare(baseline_cross['episodes'], after_cross['episodes'])
    cross_delta = cross_cmp.get('delta_pass_rate')
    cross_invariant = (
        bool(cross_cmp['matched_seeds'])
        and (cross_delta is not None and abs(cross_delta) <= 1e-6)
        and cross_cmp['paired_losses'] == 0
    )

    overall_target = paired_compare(all_before_target_eps, all_after_target_eps)
    receipt = {
        'schema': RECEIPT_SCHEMA,
        'created_at': time.time(),
        'elapsed_seconds': round(time.time() - started, 2),
        'code': _git_provenance(),
        'actor': actor_info,
        'actor_attestation': actor_attestation,
        'config': {
            'compile_mode': compile_mode,
            'samples_per_task': samples,
            'train_samples': int(train_samples),
            'seed_base': seed_base,
            'min_train_episodes': min_train_episodes,
            'max_train_episodes': max_train_episodes,
            'max_turns': int(max_turns),
            'context_tokens': int(context_tokens),
            'parameterization': parameterization,
            'target_classes': _parse_target_classes(target_classes),
            'anchor_kl': float(anchor_kl),
            'prox_lambda': float(prox_lambda),
            'episode_balanced': bool(episode_balanced),
            'query_gate': bool(query_gate),
            'min_query_gain': float(min_query_gain),
            'level_lr_scale': float(level_lr_scale),
            'per_function': bool(per_function),
            'folder_rank': int(folder_rank),
            'lambda_rank': int(lambda_rank),
            'rank': rank,
            'lr': lr,
            'steps': steps,
            'adapter_scale': adapter_scale,
            'top_p': top_p,
        },
        'disjointness': disjoint_checks,
        'overall_target': overall_target,
        'cross_program': {
            'cases': len(cross_cases),
            'cases_ids_sha256': _row_ids_sha256(cross_cases),
            'invariant': cross_invariant,
            'comparison': cross_cmp,
            'baseline_episodes': baseline_cross['episodes'],
            'after_episodes': after_cross['episodes'],
        },
        'programs': program_reports,
    }
    write_json_durable(out_dir / 'receipt.json', receipt)
    return receipt


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--spec', type=Path, required=True, help='Benchmark spec JSON (programs + cross_program_cases)')
    p.add_argument('--endpoint', required=True, help='Live attested SGLang/native actor base URL')
    p.add_argument('--out', type=Path, required=True, help='Output directory for runs, compiled artifacts, and receipt.json')
    p.add_argument('--runtime', type=Path, default=REPO / 'ts-host', help='ts-host runtime directory')
    p.add_argument('--compile-mode', choices=('auto', 't3', 'tune', 'both'), default='auto',
                   help='Compilation path: auto, live T3 compiled-site (t3), tune.build softStates+LoRA (tune), or both')
    p.add_argument('--compile-site-url', default=None, help='Optional explicit Mode-P T3 compile-site URL')
    p.add_argument('--checkpoint', type=Path, default=None, help='Frozen native checkpoint .pt (required for tune/both)')
    p.add_argument('--base', type=Path, default=None, help='Optional HF base model directory')
    p.add_argument('--samples', type=int, default=DEFAULT_SAMPLES, help='Samples per held test case (matched seeds)')
    p.add_argument('--train-samples', type=int, default=DEFAULT_TRAIN_SAMPLES,
                   help='Samples per train case when collecting live few-shot train episodes (default: 4)')
    p.add_argument('--workers', type=int, default=DEFAULT_WORKERS, help='Concurrent live episode slots')
    p.add_argument('--seed-base', type=int, default=DEFAULT_SEED_BASE)
    p.add_argument('--min-train-episodes', type=int, default=DEFAULT_MIN_TRAIN_EPISODES)
    p.add_argument('--max-train-episodes', type=int, default=DEFAULT_MAX_TRAIN_EPISODES)
    p.add_argument('--parameterization', choices=('native-subspace', 'free-lora', 'soft-only'),
                   default=DEFAULT_PARAMETERIZATION,
                   help='Adapter parameterization for few-shot tune.build (default: native-subspace)')
    p.add_argument('--target-classes', default=DEFAULT_TARGET_CLASSES,
                   help='Comma-separated target classes (e.g. attention, conv-projection, mlp) or all (default: attention)')
    p.add_argument('--anchor-kl', type=float, default=DEFAULT_ANCHOR_KL,
                   help='Base-model k2 KL anchor weight on supervised tokens (default: 0.05)')
    p.add_argument('--prox-lambda', type=float, default=DEFAULT_PROX_LAMBDA,
                   help='Unnormalized proximal L2 regularization weight (default: 1e-3)')
    p.add_argument('--episode-balanced', action=argparse.BooleanOptionalAction, default=DEFAULT_EPISODE_BALANCED,
                   help='Weight turns by 1/(turns in episode) so short and long episodes contribute equally (default: on)')
    p.add_argument('--query-gate', action=argparse.BooleanOptionalAction, default=DEFAULT_QUERY_GATE,
                   help='Hold out a deterministic query split and roll back if query NLL does not improve (default: on)')
    p.add_argument('--min-query-gain', type=float, default=DEFAULT_MIN_QUERY_GAIN,
                   help='Minimum held-out query NLL drop required to accept a few-shot fit (default: 2e-4; 0.0 opt-out)')
    p.add_argument('--level-lr-scale', type=float, default=DEFAULT_LEVEL_LR_SCALE,
                   help='Tree-level LR multiplier (preserves Recipe default 0.25 unless overridden)')
    p.add_argument('--per-function', action=argparse.BooleanOptionalAction, default=DEFAULT_PER_FUNCTION,
                   help='Enable hierarchical tree/folder/lambda per-function specialization when definition_id is present (default: on)')
    p.add_argument('--folder-rank', type=int, default=DEFAULT_FOLDER_RANK,
                   help='LoRA rank for folder-level nodes in hierarchical per-function mode (default: 4)')
    p.add_argument('--lambda-rank', type=int, default=DEFAULT_LAMBDA_RANK,
                   help='LoRA rank for lambda-level nodes in hierarchical per-function mode (default: 2)')
    p.add_argument('--rank', type=int, default=8, help='LoRA rank for few-shot tune.build')
    p.add_argument('--lr', type=float, default=5e-5, help='Safe LFM3 few-shot LoRA learning rate')
    p.add_argument('--steps', type=int, default=16, help='Max optimization steps for few-shot tune.build')
    p.add_argument('--batch-rows', type=int, default=4)
    p.add_argument('--adapter-scale', type=float, default=1.0)
    p.add_argument('--device', default='cuda')
    p.add_argument('--dtype', default='bfloat16')
    p.add_argument('--case-seconds', type=int, default=DEFAULT_CASE_SECONDS)
    p.add_argument('--max-model-requests', type=int, default=DEFAULT_MAX_MODEL_REQUESTS)
    p.add_argument('--max-turns', type=int, default=DEFAULT_MAX_TURNS)
    p.add_argument('--context-tokens', type=int, default=DEFAULT_CONTEXT_TOKENS)
    p.add_argument('--top-p', type=float, default=DEFAULT_TOP_P)
    p.add_argument('--sglang-url', default=None,
                   help='Optional local SGLang backend URL (e.g. http://127.0.0.1:19530) started with '
                        '--sglang-memory-saver so GPU/RAM is released during tune.build and resumed after')
    p.add_argument('--sglang-release-tags', default='kv_cache,weights,cuda_graph',
                   help='Comma-separated SGLang memory_saver tags to release during tune.build')
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    programs, cross_cases, _ = load_benchmark_spec(
        args.spec,
        min_train_episodes=args.min_train_episodes,
        max_train_episodes=args.max_train_episodes,
    )
    receipt = run_benchmark(
        programs=programs,
        cross_cases=cross_cases,
        endpoint=args.endpoint,
        out_dir=args.out,
        runtime=args.runtime,
        compile_mode=args.compile_mode,
        compile_site_url=args.compile_site_url,
        checkpoint=args.checkpoint,
        base_model=args.base,
        samples=args.samples,
        train_samples=args.train_samples,
        workers=args.workers,
        seed_base=args.seed_base,
        min_train_episodes=args.min_train_episodes,
        max_train_episodes=args.max_train_episodes,
        parameterization=args.parameterization,
        target_classes=args.target_classes,
        anchor_kl=args.anchor_kl,
        prox_lambda=args.prox_lambda,
        episode_balanced=args.episode_balanced,
        query_gate=args.query_gate,
        min_query_gain=args.min_query_gain,
        level_lr_scale=args.level_lr_scale,
        per_function=args.per_function,
        folder_rank=args.folder_rank,
        lambda_rank=args.lambda_rank,
        rank=args.rank,
        lr=args.lr,
        steps=args.steps,
        batch_rows=args.batch_rows,
        adapter_scale=args.adapter_scale,
        device=args.device,
        dtype=args.dtype,
        case_seconds=args.case_seconds,
        max_model_requests=args.max_model_requests,
        max_turns=args.max_turns,
        context_tokens=args.context_tokens,
        top_p=args.top_p,
        sglang_url=args.sglang_url,
        sglang_release_tags=args.sglang_release_tags,
    )
    print(json.dumps({
        'receipt': str(Path(args.out) / 'receipt.json'),
        'overall_target': receipt['overall_target'],
        'cross_program_invariant': receipt['cross_program']['invariant'],
    }, indent=1))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
