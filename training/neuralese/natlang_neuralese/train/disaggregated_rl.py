"""Disaggregated RL exchange protocol and TPU-native RL learner step for NatLang LFM3.

Decouples rollout collection (GPU SGLang actors on DGX / Pop running dynamic multi-turn NatLang
programs) from gradient updates (TPU v5e/v6e or remote accelerator running static-bucketed
``Lfm3Learner`` steps).

Wire protocol:
- GPU rollout coordinator lowers verified groups into a self-contained ``RolloutBatchPacket``
  (chains, decisions, episode advantages/scales, actor log-probs, replay chains, hyperparameters).
- TPU learner executes the exact NatLang GRPO/GSPO + KL + LUFFY + decision objective in fixed
  token buckets with periodic gradient checks and publishes compact
  ~130 MB FP32 LoRA factors + trainable rows (``learner_state.export_adapter_factors``).
- GPU rollout coordinator pulls the ~130 MB factors, merges them on CPU (``merge_policy_state``),
  and hot-rebinds local + remote SGLang actors in place — without ever pausing SGLang to free
  GPU memory for training.

Supports both an atomic directory queue (``DisaggregatedExchange`` — local, NFS, rsync, or GCS)
and a zero-dependency HTTP bridge (``DisaggregatedHTTPServer`` / ``DisaggregatedHTTPClient`` —
ideal for Colab TPU over an existing SSH ControlMaster tunnel).
"""
from __future__ import annotations

import collections
import gc
import hashlib
import http.client
import http.server
import json
import math
import os
import pickle
import shlex
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from ..common.decision_objective import decision_forward_key, option_sequence_scores
from ..common.hashing import sha256_file_hex
from ..common.jsonio import write_json_durable
from ..devices import (
    DeferredMetricAccumulator,
    empty_cache,
    peak_memory_allocated_gib,
    reset_peak_memory_stats,
    synchronize_device,
)
from . import lfm3_fast
from .learner_state import FACTOR_EXPORT_SCHEMA, export_adapter_factors
from .lfm3_learner import Lfm3Learner, OOMRetryPlan, run_step_with_oom_retry

BATCH_SCHEMA = 'natlang.disaggregated-rl-batch/1'
RESULT_SCHEMA = 'natlang.disaggregated-rl-result/1'
RATIO_FREE_ROLES = ('sd_teacher', 'replay', 'rrl', 'teacher_action')


def _compress_bytes(raw: bytes) -> tuple[bytes, str]:
    try:
        import zstandard as zstd
        return zstd.ZstdCompressor(level=3).compress(raw), 'zstd'
    except ImportError:
        import gzip
        return gzip.compress(raw, compresslevel=3, mtime=0), 'gzip'


def _decompress_bytes(raw: bytes, codec: str) -> bytes:
    if codec == 'zstd':
        import zstandard as zstd
        return zstd.ZstdDecompressor().decompress(raw)
    if codec == 'gzip':
        import gzip
        return gzip.decompress(raw)
    if codec in ('none', 'raw', ''):
        return raw
    raise ValueError(f'unsupported batch compression codec {codec!r}')


@dataclass
class RolloutBatchPacket:
    """Self-contained lowered RL rollout batch transferred from GPU actors to a remote/TPU learner."""

    step: int
    base_checkpoint_sha256: str
    actor_policy_version: int
    chains: list[dict[str, Any]]
    decisions: list[dict[str, Any]] = field(default_factory=list)
    scales: dict[Any, tuple[float, float]] = field(default_factory=dict)
    think_renorms: dict[Any, tuple[float, float]] = field(default_factory=dict)
    step_data: float = 1.0
    hyperparams: dict[str, Any] = field(default_factory=dict)
    fixed_states: dict[str, bytes] = field(default_factory=dict)
    summary: dict[str, Any] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)

    def to_payload(self) -> dict[str, Any]:
        return {
            'schema': BATCH_SCHEMA,
            'step': int(self.step),
            'base_checkpoint_sha256': str(self.base_checkpoint_sha256),
            'actor_policy_version': int(self.actor_policy_version),
            'chains': self.chains,
            'decisions': self.decisions,
            'scales': self.scales,
            'think_renorms': self.think_renorms,
            'step_data': float(self.step_data),
            'hyperparams': dict(self.hyperparams),
            'fixed_states': dict(self.fixed_states),
            'summary': dict(self.summary),
            'created_at': float(self.created_at),
        }

    @classmethod
    def from_payload(cls, data: dict[str, Any]) -> 'RolloutBatchPacket':
        if data.get('schema') != BATCH_SCHEMA:
            raise ValueError(f'unsupported rollout batch schema {data.get("schema")!r}')
        return cls(
            step=int(data['step']),
            base_checkpoint_sha256=str(data['base_checkpoint_sha256']),
            actor_policy_version=int(data.get('actor_policy_version', 0)),
            chains=list(data.get('chains') or ()),
            decisions=list(data.get('decisions') or ()),
            scales=dict(data.get('scales') or {}),
            think_renorms=dict(data.get('think_renorms') or {}),
            step_data=float(data.get('step_data', 1.0)),
            hyperparams=dict(data.get('hyperparams') or {}),
            fixed_states=dict(data.get('fixed_states') or {}),
            summary=dict(data.get('summary') or {}),
            created_at=float(data.get('created_at', 0.0)),
        )


@dataclass
class LearnerStepResult:
    """Published outcome of one disaggregated learner step, referencing its compact FP32 LoRA factors."""

    step: int
    base_checkpoint_sha256: str
    effective_policy_sha256: str
    adapter_factors_sha256: str
    factors_relpath: str
    skipped_nonfinite: bool = False
    metrics: dict[str, Any] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)

    def to_dict(self) -> dict[str, Any]:
        return {
            'schema': RESULT_SCHEMA,
            'step': int(self.step),
            'base_checkpoint_sha256': str(self.base_checkpoint_sha256),
            'effective_policy_sha256': str(self.effective_policy_sha256),
            'adapter_factors_sha256': str(self.adapter_factors_sha256),
            'factors_relpath': str(self.factors_relpath),
            'skipped_nonfinite': bool(self.skipped_nonfinite),
            'metrics': dict(self.metrics),
            'created_at': float(self.created_at),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> 'LearnerStepResult':
        if data.get('schema') != RESULT_SCHEMA:
            raise ValueError(f'unsupported learner result schema {data.get("schema")!r}')
        return cls(
            step=int(data['step']),
            base_checkpoint_sha256=str(data['base_checkpoint_sha256']),
            effective_policy_sha256=str(data['effective_policy_sha256']),
            adapter_factors_sha256=str(data['adapter_factors_sha256']),
            factors_relpath=str(data['factors_relpath']),
            skipped_nonfinite=bool(data.get('skipped_nonfinite', False)),
            metrics=dict(data.get('metrics') or {}),
            created_at=float(data.get('created_at', 0.0)),
        )


def serialize_batch_bytes(packet: RolloutBatchPacket) -> tuple[bytes, str]:
    raw = pickle.dumps(packet.to_payload(), protocol=pickle.HIGHEST_PROTOCOL)
    return _compress_bytes(raw)


def deserialize_batch_bytes(blob: bytes, codec: str) -> RolloutBatchPacket:
    payload = pickle.loads(_decompress_bytes(blob, codec))
    return RolloutBatchPacket.from_payload(payload)


class DisaggregatedExchange:
    """Atomic directory-backed queue connecting GPU rollout coordinators and a remote/TPU learner."""

    def __init__(self, root: str | Path):
        self.root = Path(root)
        self.batches_dir = self.root / 'batches'
        self.results_dir = self.root / 'results'
        self.control_dir = self.root / 'control'
        for d in (self.batches_dir, self.results_dir, self.control_dir):
            d.mkdir(parents=True, exist_ok=True)

    def batch_manifest_path(self, step: int) -> Path:
        return self.batches_dir / f'step-{int(step):06d}-batch.json'

    def result_manifest_path(self, step: int) -> Path:
        return self.results_dir / f'step-{int(step):06d}-result.json'

    def factors_dir(self, step: int) -> Path:
        return self.results_dir / f'step-{int(step):06d}-factors'

    def stop_requested(self) -> bool:
        return (self.control_dir / 'stop').exists()

    def request_stop(self) -> Path:
        path = self.control_dir / 'stop'
        path.write_text(f'stopped at {time.time()}\n')
        return path

    def submit_batch(self, packet: RolloutBatchPacket) -> dict[str, Any]:
        """Atomically write rollout batch blob first, then commit its checksummed manifest."""
        step = int(packet.step)
        if self.result_manifest_path(step).exists():
            raise ValueError(f'Step {step} is already committed. Fetch its result instead.')
        blob, codec = serialize_batch_bytes(packet)
        if self.batch_manifest_path(step).exists():
            previous = json.loads(self.batch_manifest_path(step).read_text())
            if previous['blob_sha256'] != hashlib.sha256(blob).hexdigest():
                raise ValueError(f'Step {step} is pending. Reattach to the existing batch.')
            return previous
        ext = 'pkl.zst' if codec == 'zstd' else 'pkl.gz' if codec == 'gzip' else 'pkl'
        blob_name = f'step-{step:06d}-batch.{ext}'
        blob_path = self.batches_dir / blob_name
        tmp_blob = self.batches_dir / f'.{blob_name}.tmp-{uuid.uuid4().hex[:8]}'
        try:
            tmp_blob.write_bytes(blob)
            os.replace(tmp_blob, blob_path)
        except BaseException:
            tmp_blob.unlink(missing_ok=True)
            raise
        blob_sha = sha256_file_hex(blob_path)
        manifest = {
            'schema': BATCH_SCHEMA,
            'step': step,
            'base_checkpoint_sha256': packet.base_checkpoint_sha256,
            'actor_policy_version': int(packet.actor_policy_version),
            'blob_file': blob_name,
            'blob_sha256': blob_sha,
            'blob_bytes': len(blob),
            'codec': codec,
            'chains': len(packet.chains),
            'decisions': len(packet.decisions),
            'created_at': float(packet.created_at),
            'summary': dict(packet.summary),
        }
        write_json_durable(self.batch_manifest_path(step), manifest)
        return manifest

    def list_batch_steps(self) -> list[int]:
        steps: list[int] = []
        for path in sorted(self.batches_dir.glob('step-*-batch.json')):
            try:
                steps.append(int(json.loads(path.read_text())['step']))
            except (OSError, ValueError, KeyError):
                continue
        return sorted(set(steps))

    def list_pending_steps(self) -> list[int]:
        return [s for s in self.list_batch_steps() if not self.result_manifest_path(s).is_file()]

    def list_result_steps(self) -> list[int]:
        steps: list[int] = []
        for path in sorted(self.results_dir.glob('step-*-result.json')):
            try:
                steps.append(int(json.loads(path.read_text())['step']))
            except (OSError, ValueError, KeyError):
                continue
        return sorted(set(steps))

    def load_batch(self, step: int, *, expected_base_sha: str | None = None) -> RolloutBatchPacket:
        manifest_path = self.batch_manifest_path(step)
        manifest = json.loads(manifest_path.read_text())
        if manifest.get('schema') != BATCH_SCHEMA:
            raise ValueError(f'unsupported batch manifest schema {manifest.get("schema")!r}')
        if expected_base_sha and manifest.get('base_checkpoint_sha256') != expected_base_sha:
            raise ValueError(
                f'step {step} base_checkpoint_sha256 {manifest.get("base_checkpoint_sha256")} != {expected_base_sha}'
            )
        blob_path = self.batches_dir / manifest['blob_file']
        actual_sha = sha256_file_hex(blob_path)
        if actual_sha != manifest['blob_sha256']:
            raise ValueError(f'step {step} batch blob checksum mismatch: {actual_sha} != {manifest["blob_sha256"]}')
        packet = deserialize_batch_bytes(blob_path.read_bytes(), manifest.get('codec', 'none'))
        if packet.step != step:
            raise ValueError(f'Batch for step {step} contains step {packet.step}. Restore the matching batch.')
        if expected_base_sha and packet.base_checkpoint_sha256 != expected_base_sha:
            raise ValueError(
                f'step {step} packet base_checkpoint_sha256 {packet.base_checkpoint_sha256} != {expected_base_sha}'
            )
        return packet

    def publish_result(
        self,
        step: int,
        learner: Lfm3Learner,
        *,
        base_checkpoint_sha256: str,
        metrics: dict[str, Any],
        skipped_nonfinite: bool = False,
        source_checkpoint_id: str = '',
    ) -> LearnerStepResult:
        """Export compact FP32 LoRA factors first, then atomically commit the step result manifest."""
        fdir = self.factors_dir(step)
        fe = export_adapter_factors(
            learner,
            fdir,
            base_checkpoint_sha256=base_checkpoint_sha256,
            learner_step=int(step),
            round_id=f'disaggregated-grpo-step-{int(step):06d}',
            source_checkpoint_id=source_checkpoint_id,
            objective_version='natlang_grpo_v1',
        )
        rel = str(fdir.relative_to(self.root))
        result = LearnerStepResult(
            step=int(step),
            base_checkpoint_sha256=str(base_checkpoint_sha256),
            effective_policy_sha256=str(fe['effective_policy_sha256']),
            adapter_factors_sha256=str(fe['adapter_factors_sha256']),
            factors_relpath=rel,
            skipped_nonfinite=bool(skipped_nonfinite),
            metrics=dict(metrics),
        )
        write_json_durable(self.result_manifest_path(step), result.to_dict())
        return result

    def load_result(self, step: int, *, expected_base_sha: str | None = None) -> LearnerStepResult:
        data = json.loads(self.result_manifest_path(step).read_text())
        res = LearnerStepResult.from_dict(data)
        if expected_base_sha and res.base_checkpoint_sha256 != expected_base_sha:
            raise ValueError(
                f'step {step} result base_checkpoint_sha256 {res.base_checkpoint_sha256} != {expected_base_sha}'
            )
        return res

    def wait_for_result(
        self,
        step: int,
        *,
        expected_base_sha: str | None = None,
        timeout_s: float = 0.0,
        poll_s: float = 0.5,
        stop_event: threading.Event | None = None,
    ) -> LearnerStepResult:
        deadline = (time.time() + float(timeout_s)) if (timeout_s is not None and float(timeout_s) > 0) else None
        path = self.result_manifest_path(step)
        while not path.is_file():
            if stop_event is not None and stop_event.is_set():
                raise InterruptedError(f'stopped waiting for disaggregated learner step {step}')
            if deadline is not None and time.time() >= deadline:
                raise TimeoutError(f'timed out waiting {timeout_s:.1f}s for disaggregated learner step {step}')
            if stop_event is not None:
                stop_event.wait(poll_s)
            else:
                time.sleep(poll_s)
        return self.load_result(step, expected_base_sha=expected_base_sha)

    def prune_old(self, *, keep: int = 3) -> int:
        """Delete old batch blobs and superseded factor directories, keeping the newest ``keep`` steps."""
        removed = 0
        keep_n = max(1, int(keep))
        for pattern, is_dir in (
            ('step-*-batch.json', False),
            ('step-*-factors', True),
        ):
            base = self.batches_dir if 'batch' in pattern else self.results_dir
            entries = sorted(base.glob(pattern))
            for victim in entries[:-keep_n]:
                if is_dir:
                    shutil.rmtree(victim, ignore_errors=True)
                    removed += 1
                else:
                    try:
                        meta = json.loads(victim.read_text())
                        blob = self.batches_dir / str(meta.get('blob_file', ''))
                        if blob.is_file():
                            blob.unlink(missing_ok=True)
                    except (OSError, ValueError):
                        pass
                    victim.unlink(missing_ok=True)
                    removed += 1
        return removed


# ---------------------------------------------------------------------------
# Pure multi-backend RL learner step (TPU / CUDA / CPU)
# ---------------------------------------------------------------------------

def _kl_term(d: torch.Tensor, estimator: str) -> torch.Tensor:
    if estimator == 'k2':
        return 0.5 * d * d
    if estimator == 'k3':
        return torch.expm1(d.clamp(max=20.0)) - d
    raise ValueError(f'unknown kl_estimator {estimator!r}')


def _policy_weight(
    rho: torch.Tensor,
    actor_logp: torch.Tensor,
    advantage: float | torch.Tensor,
    rho_cap: float,
    tail_floor: float | None,
    unsampled_exempt: torch.Tensor | None = None,
) -> tuple[torch.Tensor, torch.Tensor]:
    weight = rho.clamp(max=float(rho_cap))
    if tail_floor is not None and float(tail_floor) < 0.0:
        adv_pos = (advantage > 0) if isinstance(advantage, torch.Tensor) else (float(advantage) > 0.0)
        tail = (actor_logp < float(tail_floor)) & adv_pos
        if unsampled_exempt is not None:
            tail = tail & (~unsampled_exempt)
        weight = torch.where(tail, torch.zeros_like(weight), weight)
    else:
        tail = torch.zeros_like(weight, dtype=torch.bool)
    return weight, tail


def _lr_data_scale(step_data: float, ref_spread: float) -> float:
    if ref_spread <= 0:
        return 1.0
    return min(1.0, max(0.0, float(step_data)) / float(ref_spread))


def _chain_target_arrays(chain: dict[str, Any]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Extract (ids, positions, targets, actor_logp, row_weight) for one lowered RL chain."""
    ids = np.asarray(chain['ids'], dtype=np.int64)
    pos_parts, tgt_parts, lp_parts, w_parts = [], [], [], []
    has_weight = False
    for start, length, row in chain['segs']:
        start_i, len_i = int(start), int(length)
        pos_parts.append(np.arange(start_i - 1, start_i + len_i - 1, dtype=np.int64))
        tgt_parts.append(np.asarray(row['sample'], dtype=np.int64))
        if 'logp' in row and row['logp'] is not None:
            lp_parts.append(np.asarray(row['logp'], dtype=np.float32))
        else:
            lp_parts.append(np.full(len_i, np.nan, dtype=np.float32))
        if 'weight' in row and row['weight'] is not None:
            has_weight = True
            w_parts.append(np.asarray(row['weight'], dtype=np.float32))
        else:
            w_parts.append(np.ones(len_i, dtype=np.float32))
    positions = np.concatenate(pos_parts) if pos_parts else np.zeros(0, dtype=np.int64)
    targets = np.concatenate(tgt_parts) if tgt_parts else np.zeros(0, dtype=np.int64)
    actor_lp = np.concatenate(lp_parts) if lp_parts else np.zeros(0, dtype=np.float32)
    weights = np.concatenate(w_parts) if (w_parts and has_weight) else np.ones(len(targets), dtype=np.float32)
    return ids, positions, targets, actor_lp, weights


def _chain_think_mask(chain: dict[str, Any], think_close: int | None) -> np.ndarray:
    """Boolean array marking tokens up to and including the first ``</think>`` per segment."""
    parts = []
    for _, length, row in chain['segs']:
        n = int(length)
        mask = np.zeros(n, dtype=bool)
        if think_close is not None:
            sample = np.asarray(row['sample'], dtype=np.int64)
            hits = np.nonzero(sample == int(think_close))[0]
            if len(hits):
                mask[: int(hits[0]) + 1] = True
            else:
                mask[:] = True
        parts.append(mask)
    return np.concatenate(parts) if parts else np.zeros(0, dtype=bool)


def _pack_chains_for_step(chains: list[dict[str, Any]], pack_tokens: int) -> list[list[int]]:
    """First-Fit Decreasing bin packing of chain indices into batches <= ``pack_tokens``.

    Gradient accumulation across chains is commutative; FFD eliminates fragmented small bins when
    short and long chains interleave, cutting TPU batch count and padding waste.
    """
    limit = max(1, int(pack_tokens))
    sizes: list[tuple[int, int]] = []
    for idx, chain in enumerate(chains):
        n = len(chain['ids'])
        sources = chain.get('sources') or {}
        if sources and chain.get('imports'):
            n += sum(len(s['ids']) for s in sources.values() if isinstance(s, dict) and 'ids' in s)
        sizes.append((n, idx))
    # Sort descending by token cost, preserving original order on ties.
    sizes.sort(key=lambda item: (-item[0], item[1]))
    batches: list[list[int]] = []
    totals: list[int] = []
    for n, idx in sizes:
        if n >= limit:
            batches.append([idx])
            totals.append(n)
            continue
        placed = False
        for bi, tot in enumerate(totals):
            if tot + n <= limit:
                batches[bi].append(idx)
                totals[bi] = tot + n
                placed = True
                break
        if not placed:
            batches.append([idx])
            totals.append(n)
    return batches


def _build_batch_tensors(
    chains: list[dict[str, Any]],
    indices: list[int],
    device: torch.device,
    *,
    passthrough: bool,
    fixed_blocks: dict[str, Any] | None = None,
    model=None,
    static_buckets: bool = False,
):
    """Pack a subset of chains (plus any pass-through producer docs) into tensors on ``device``.

    When ``static_buckets=True``, pre-pads ``ids`` to ``static_bucket_tokens``, pre-pads head
    ``positions``/``targets`` to ``head_bucket_rows``, and converts pass-through splices into
    fixed-shape ``(bucket_t,)`` ``pass_gather`` indices on CPU so TPU/XLA never sees variable
    input lengths or dynamic ``F.pad`` / ``index_put`` shapes.
    """
    id_parts, pos_parts, tgt_parts, lengths = [], [], [], []
    plan_parts = []
    offset = 0
    per_chain_meta = []
    for idx in indices:
        chain = chains[idx]
        ids_np, pos_np, tgt_np, actor_lp_np, w_np = _chain_target_arrays(chain)
        id_parts.append(ids_np)
        pos_parts.append(pos_np + offset)
        tgt_parts.append(tgt_np)
        lengths.append(len(ids_np))
        imports = chain.get('imports') or ()
        if imports:
            plan_parts.append((offset, imports, chain.get('sources') or {}))
        per_chain_meta.append((idx, len(tgt_np), actor_lp_np, w_np))
        offset += len(ids_np)

    all_ids_np = np.concatenate(id_parts)
    plan = None
    if plan_parts:
        plan = lfm3_fast.passthrough_plan(plan_parts, len(all_ids_np), frozen_all=not passthrough)
        if plan['documents']:
            doc_arrays = [np.asarray(d, dtype=np.int64) for d in plan['documents']]
            all_ids_np = np.concatenate([all_ids_np, *doc_arrays])
            lengths.extend(len(d) for d in doc_arrays)

    orig_total = int(len(all_ids_np))
    if static_buckets:
        bucket_t = lfm3_fast.static_bucket_tokens(orig_total)
        pad_t = bucket_t - orig_total
        if pad_t > 0:
            all_ids_np = np.pad(all_ids_np, (0, pad_t), constant_values=0)
            lengths.append(pad_t)
    else:
        bucket_t = orig_total

    imports_dict = None
    if plan is not None:
        stored = None
        if plan['fixed']:
            if fixed_blocks is None or model is None:
                raise ValueError(f'{len(plan["fixed"])} fixed imports require serialized fixed_states')
            spans = [(row, fixed_blocks[key]) for row, key in plan['fixed']]
            stored = lfm3_fast.import_tensors(model, spans, device=device)
        if static_buckets and plan['rows']:
            imports_dict = dict(stored) if stored is not None else {}
            gather_np = np.arange(bucket_t, dtype=np.int64)
            rows_arr = np.asarray(plan['rows'], dtype=np.int64)
            src_arr = np.asarray(plan['source'], dtype=np.int64)
            gather_np[rows_arr] = src_arr
            imports_dict['pass_gather'] = torch.from_numpy(gather_np).to(device)
            if any(plan['frozen']):
                frozen_np = np.zeros(bucket_t, dtype=np.bool_)
                frozen_np[rows_arr] = np.asarray(plan['frozen'], dtype=np.bool_)
                imports_dict['pass_frozen_full'] = torch.from_numpy(frozen_np).to(device)
        else:
            imports_dict = lfm3_fast.passthrough_tensors(plan, device, stored)

    pos_np_raw = np.ascontiguousarray(np.concatenate(pos_parts), dtype=np.int64)
    tgt_np_raw = np.ascontiguousarray(np.concatenate(tgt_parts), dtype=np.int64)
    orig_m = int(len(pos_np_raw))
    if static_buckets and orig_m > 0:
        padded_m = lfm3_fast.head_bucket_rows(orig_m, lfm3_fast.LOGIT_CHUNK)
        pad_m = padded_m - orig_m
        if pad_m > 0:
            pos_np = np.pad(pos_np_raw, (0, pad_m), constant_values=0)
            tgt_np = np.pad(tgt_np_raw, (0, pad_m), constant_values=0)
        else:
            pos_np, tgt_np = pos_np_raw, tgt_np_raw
    else:
        pos_np, tgt_np = pos_np_raw, tgt_np_raw

    ids_t = torch.from_numpy(np.ascontiguousarray(all_ids_np, dtype=np.int64)).to(device)
    pos_t = torch.from_numpy(np.ascontiguousarray(pos_np, dtype=np.int64)).to(device)
    tgt_t = torch.from_numpy(np.ascontiguousarray(tgt_np, dtype=np.int64)).to(device)
    return ids_t, pos_t, tgt_t, lengths, imports_dict, per_chain_meta, pos_np, orig_m, orig_total


def _reference_matches_learner(learner: Lfm3Learner, ref_bundles: tuple, ref_rows) -> bool:
    """Return True iff the frozen reference policy is bit-identical to the current learner policy.

    Before optimizer step 1 (all LoRA B factors identically zero and trainable rows unchanged),
    ``snapshot_reference()`` returns ``ref_bundles = ()`` (bare base). In that case—or whenever
    ``ref_bundles`` matches ``learner.bundles`` tensor-for-tensor—``logp_ref == logp_policy``
    identically, so both ``k2`` and ``k3`` KL values and their derivatives w.r.t. ``logp_policy``
    are identically zero. Skipping the reference forward pass saves an entire forward pass over
    all chains with bit-identical gradients.
    """
    cur_bundles = learner.bundles
    if not ref_bundles:
        for cur_b in cur_bundles:
            for _, cl in cur_b.iter_leaves():
                if not bool((cl.b.detach() == 0).all().item()):
                    return False
    else:
        if len(cur_bundles) != len(ref_bundles):
            return False
        for cur_b, ref_b in zip(cur_bundles, ref_bundles):
            cur_leaves = list(cur_b.iter_leaves())
            ref_leaves = list(ref_b.iter_leaves())
            if len(cur_leaves) != len(ref_leaves):
                return False
            for (ck, cl), (rk, rl) in zip(cur_leaves, ref_leaves):
                if ck != rk or not (torch.equal(cl.a, rl.a) and torch.equal(cl.b, rl.b)):
                    return False
    cur_rows = learner.trainable_rows
    if cur_rows is None and ref_rows is None:
        return True
    if cur_rows is None or ref_rows is None:
        return False
    return torch.equal(cur_rows.rows, ref_rows.rows)


def execute_disaggregated_rl_step(
    learner: Lfm3Learner,
    optimizer: torch.optim.Optimizer,
    packet: RolloutBatchPacket,
    *,
    ref_bundles: tuple = (),
    ref_rows=None,
    oom_plan: OOMRetryPlan | None = None,
    static_buckets: bool | None = None,
) -> tuple[bool, dict[str, Any]]:
    """Execute one exact NatLang GRPO/GSPO + KL + decision step on ``learner.device`` (TPU, CUDA, or CPU).

    Uses static bucket padding on TPU (or when ``static_buckets=True``) and accumulates all inner-loop
    diagnostics in a device-resident ``DeferredMetricAccumulator`` so zero mid-step host syncs occur
    during gradient accumulation.

    Returns ``(updated, metrics_dict)`` where ``updated=False`` indicates a non-finite gradient skip.
    """
    model = learner.model
    device = learner.device
    hp = packet.hyperparams
    kl_beta = float(hp.get('kl_beta', 0.02))
    kl_estimator = str(hp.get('kl_estimator', 'k2'))
    rho_cap = float(hp.get('rho_cap', 2.0))
    top_p = float(hp.get('top_p', 0.95))
    non_student_loss = str(hp.get('non_student_loss', 'full'))
    tail_logp_floor = hp.get('tail_logp_floor', -7.0)
    tail_logp_floor = None if (tail_logp_floor is None or float(tail_logp_floor) >= 0.0) else float(tail_logp_floor)
    rl_think_weight = float(hp.get('rl_think_weight', 0.20))
    jolt_is_shaping = str(hp.get('jolt_is_shaping', 'luffy'))
    lr_base = float(hp.get('lr', 1e-4))
    warmup = max(1, int(hp.get('warmup', 2)))
    lr_ref_spread = float(hp.get('lr_reference_spread', 12.0))
    data_scaled_gradient = bool(hp.get('data_scaled_gradient', True))
    clip = float(hp.get('clip', 1.0))
    passthrough = not bool(hp.get('no_neuralese_passthrough', False))
    think_close = hp.get('think_close_id', None)
    decision_token_kl = bool(hp.get('decision_token_kl', True))
    activation_gib = float(hp.get('activation_gib', 22.0))
    pack_tokens = int(hp.get('pack_tokens', -1))
    if pack_tokens <= 0:
        pack_tokens = max(512, lfm3_fast.resident_tokens(model, activation_gib, parameterization='lora+rows'))

    plan = oom_plan or OOMRetryPlan(pack_tokens=pack_tokens, activation_gib=activation_gib)
    use_static = bool(static_buckets) if static_buckets is not None else (device.type == 'tpu')
    reference_active = kl_beta > 0.0

    # Decode any serialized fixed native states lazily once.
    fixed_blocks: dict[str, Any] | None = None
    if packet.fixed_states:
        fixed_blocks = {k: pickle.loads(v) for k, v in packet.fixed_states.items()}

    t_start = time.time()
    phase_s: dict[str, float] = {}
    reset_peak_memory_stats(device)
    model.train()

    chains = packet.chains
    decisions = packet.decisions
    scales = packet.scales
    think_renorms = packet.think_renorms
    # Preserve per-chain reference log-probs across any OOM retry of the policy backward pass so
    # Loop 1 never has to recompute already-cached chains if Loop 2 shrinks pack_tokens/activation_gib.
    refs: dict[int, torch.Tensor] = {}
    work = {'oom_retries': 0}

    def _run_step_body(cur_pack: int, cur_act: float):
        batches = _pack_chains_for_step(chains, cur_pack)
        forward_tokens = 0
        padding_tokens = 0
        acc = DeferredMetricAccumulator()

        # 1. Reference pass (frozen start policy via reference_view, zero base weight copy).
        # On TPU, inputs are pre-padded to static buckets on CPU and reference log-probs are copied
        # to CPU at full static bucket length before slicing, so zero dynamic shapes ever hit XLA
        # and host RAM stays O(1) across steps with hundreds of microbatches.
        # When the learner is bit-identical to the reference (e.g. step 1 before the first update),
        # KL and dKL/dlogp are identically zero, so we skip the redundant forward pass.
        t_ref = time.time()
        n_batches = len(batches)
        ref_identical = reference_active and _reference_matches_learner(learner, ref_bundles, ref_rows)
        if ref_identical and device.type == 'tpu':
            print(json.dumps({
                'event': 'tpu_rl_phase',
                'step': int(packet.step),
                'phase': 'reference_skipped_identical',
                'total': n_batches,
            }), flush=True)
        if reference_active and batches and not ref_identical:
            with torch.no_grad():
                for bi, batch_idx in enumerate(batches, 1):
                    if all(chains[i].get('role') in ('sd_teacher', 'replay', 'teacher') or i in refs for i in batch_idx):
                        continue
                    ids_t, pos_t, tgt_t, lengths, imports_d, meta, _, orig_m, _ = _build_batch_tensors(
                        chains, batch_idx, device, passthrough=passthrough,
                        fixed_blocks=fixed_blocks, model=model, static_buckets=use_static,
                    )
                    if orig_m == 0:
                        continue
                    lfm3_fast.set_checkpointing(model, int(ids_t.shape[0]), cur_act, parameterization='lora+rows')
                    h_ref = lfm3_fast.hidden(
                        model, ids_t, lengths, imports_d,
                        adapters=ref_bundles, trainable_rows=ref_rows if ref_rows is not None else False,
                        fp8_base=learner.fp8_base, static_buckets=use_static, keep_padded=use_static,
                    )
                    logp_ref_full = -lfm3_fast.linear_nll(
                        h_ref.index_select(0, pos_t), model.lm_head.weight, tgt_t,
                        trainable_rows=ref_rows if ref_rows is not None else False,
                        static_buckets=use_static,
                    )
                    if device.type == 'tpu':
                        synchronize_device(device)
                        logp_ref = logp_ref_full.detach().cpu()[:orig_m]
                    else:
                        logp_ref = logp_ref_full.detach()[:orig_m]
                    counts = [m[1] for m in meta]
                    for (idx, _cnt, _alp, _w), part in zip(meta, logp_ref.split(counts)):
                        refs[idx] = part.detach()
                    if device.type == 'tpu' and (bi <= 10 or (bi <= 50 and bi % 10 == 0) or bi % 50 == 0 or bi == n_batches):
                        print(json.dumps({
                            'event': 'tpu_rl_phase',
                            'step': int(packet.step),
                            'phase': 'reference',
                            'done': bi,
                            'total': n_batches,
                            'bucket': int(ids_t.shape[0]),
                            'elapsed_s': round(time.time() - t_ref, 1),
                        }), flush=True)
        synchronize_device(device)
        phase_s['reference_forward'] = round(time.time() - t_ref, 3)

        # 2. Policy forward + backward across packed static-bucketed batches.
        t_pol = time.time()
        learner.zero_grad(set_to_none=True)
        total_loss_tokens = 0
        verified_tpu_shapes: set[tuple[int, bool]] = set()
        for bi, batch_idx in enumerate(batches, 1):
            ids_t, pos_t, tgt_t, lengths, imports_d, meta, pos_np, orig_m, unpadded = _build_batch_tensors(
                chains, batch_idx, device, passthrough=passthrough,
                fixed_blocks=fixed_blocks, model=model, static_buckets=use_static,
            )
            if orig_m == 0:
                continue
            lfm3_fast.set_checkpointing(model, int(ids_t.shape[0]), cur_act, parameterization='lora+rows')
            h = lfm3_fast.hidden(
                model, ids_t, lengths, imports_d,
                adapters=learner.bundles, trainable_rows=learner.trainable_rows,
                fp8_base=learner.fp8_base, static_buckets=use_static, keep_padded=use_static,
            )
            padded_m = int(pos_t.shape[0])
            inv_cpu = lfm3_fast.build_gather_inverse(
                pos_np, int(h.shape[0]), padded_len=padded_m, orig_len=orig_m,
            ) if device.type == 'tpu' else None
            inv_t = None if inv_cpu is None else inv_cpu.to(device)
            h_head = lfm3_fast.gather_rows(h, pos_t, inv_t)
            if top_p < 1.0:
                nll_full, nucleus_nll_full, _outside_full = lfm3_fast.linear_nll_nucleus(
                    h_head, model.lm_head.weight, tgt_t, top_p,
                    trainable_rows=learner.trainable_rows, static_buckets=use_static,
                )
                logp_full, policy_full = -nll_full, -nucleus_nll_full
            else:
                logp_full = policy_full = -lfm3_fast.linear_nll(
                    h_head, model.lm_head.weight, tgt_t,
                    trainable_rows=learner.trainable_rows, static_buckets=use_static,
                )

            if use_static:
                # Vectorize the entire GRPO/LUFFY/think-weight/KL loss over the flat static
                # ``(padded_m,)`` tensor so TPU/XLA executes one static-shape loss graph per
                # head bucket with zero dynamic ``[:orig_m]`` or per-chain ``.split(counts)``.
                valid_np = np.zeros(padded_m, dtype=np.float32)
                actor_lp_pad = np.zeros(padded_m, dtype=np.float32)
                ratio_free_np = np.ones(padded_m, dtype=np.bool_)
                row_w_pad = np.zeros(padded_m, dtype=np.float32)
                adv_pad = np.zeros(padded_m, dtype=np.float32)
                scale_pad = np.zeros(padded_m, dtype=np.float32)
                think_mul_pad = np.ones(padded_m, dtype=np.float32)
                use_full_np = np.zeros(padded_m, dtype=np.bool_)
                luffy_np = np.zeros(padded_m, dtype=np.bool_)
                apply_tail_np = np.zeros(padded_m, dtype=np.bool_)
                kl_active_np = np.zeros(padded_m, dtype=np.float32)
                ref_pad = np.zeros(padded_m, dtype=np.float32)
                kl_tokens = 0
                cur_off = 0
                for idx, cnt, actor_lp_np, w_np in meta:
                    if cnt == 0:
                        continue
                    end = cur_off + cnt
                    total_loss_tokens += cnt
                    chain = chains[idx]
                    role = chain.get('role')
                    ep_key = chain.get('episode')
                    token_scale = float(scales.get(ep_key, (1.0 / max(1, len(chains)), 0.0))[0])
                    adv = float(chain.get('advantage', 0.0))
                    is_ratio_free = role in RATIO_FREE_ROLES or bool(np.isnan(actor_lp_np).any())
                    valid_np[cur_off:end] = 1.0
                    ratio_free_np[cur_off:end] = is_ratio_free
                    if not is_ratio_free:
                        actor_lp_pad[cur_off:end] = actor_lp_np
                    row_w_pad[cur_off:end] = w_np
                    adv_pad[cur_off:end] = adv
                    scale_pad[cur_off:end] = token_scale
                    if non_student_loss == 'full' and role in ('sd_teacher', 'replay', 'teacher', 'teacher_action'):
                        use_full_np[cur_off:end] = True
                    if role == 'teacher' and jolt_is_shaping == 'luffy':
                        luffy_np[cur_off:end] = True
                    elif tail_logp_floor is not None and role not in ('replay', 'sd_teacher'):
                        apply_tail_np[cur_off:end] = True
                    if rl_think_weight < 1.0 and think_close is not None and role not in ('sd_teacher', 'teacher', 'rrl'):
                        t_mask_np = _chain_think_mask(chain, think_close)
                        t_mul, a_mul = think_renorms.get(ep_key, (rl_think_weight, 1.0))
                        think_mul_pad[cur_off:end] = np.where(t_mask_np, float(t_mul), float(a_mul))
                    ref = refs.get(idx)
                    if ref is not None and kl_beta > 0.0 and role not in ('sd_teacher', 'replay', 'teacher'):
                        ref_pad[cur_off:end] = ref.detach().cpu().numpy()
                        kl_active_np[cur_off:end] = 1.0
                        kl_tokens += cnt
                    cur_off = end

                valid_t = torch.from_numpy(valid_np).to(device)
                actor_lp_t = torch.from_numpy(actor_lp_pad).to(device)
                ratio_free_t = torch.from_numpy(ratio_free_np).to(device)
                row_w_t = torch.from_numpy(row_w_pad).to(device)
                adv_t = torch.from_numpy(adv_pad).to(device)
                scale_t = torch.from_numpy(scale_pad).to(device)
                think_mul_t = torch.from_numpy(think_mul_pad).to(device)
                use_full_t = torch.from_numpy(use_full_np).to(device)
                luffy_t = torch.from_numpy(luffy_np).to(device)
                apply_tail_t = torch.from_numpy(apply_tail_np).to(device)

                eff_policy_logp = torch.where(use_full_t, logp_full, policy_full)
                with torch.no_grad():
                    eff_actor_lp = torch.where(ratio_free_t, logp_full.detach(), actor_lp_t)
                    log_rho = (logp_full.detach() - eff_actor_lp) * valid_t
                    rho = log_rho.clamp(max=20.0).exp()
                    std_w = rho.clamp(max=float(rho_cap))
                    if tail_logp_floor is not None:
                        tail_mask = apply_tail_t & (eff_actor_lp < float(tail_logp_floor)) & (adv_t > 0.0)
                        std_w = torch.where(tail_mask, torch.zeros_like(std_w), std_w)
                    p_stu = logp_full.detach().exp().float()
                    luffy_w = p_stu / (p_stu + 0.1)
                    weight = torch.where(luffy_t, luffy_w, std_w) * row_w_t
                    pg_weight = weight * think_mul_t

                loss = -(pg_weight * adv_t * eff_policy_logp * scale_t * valid_t).sum()
                kl_val = None
                if kl_tokens > 0:
                    kl_active_t = torch.from_numpy(kl_active_np).to(device)
                    ref_t = torch.from_numpy(ref_pad).to(device)
                    d_kl = (ref_t - logp_full) * kl_active_t
                    kl_term_val = _kl_term(d_kl, kl_estimator) * row_w_t * kl_active_t
                    loss = loss + (kl_beta * (kl_term_val * scale_t).sum())
                    kl_val = ((torch.expm1(d_kl.detach().clamp(max=20.0)) - d_kl.detach()) * kl_active_t).sum() / float(kl_tokens)

                denom = float(max(1, orig_m))
                acc.update({
                    'rho': (rho * valid_t).sum() / denom,
                    'abs_log_rho': (log_rho.abs() * valid_t).sum() / denom,
                    'rho_capped': ((rho > rho_cap).float() * valid_t).sum() / denom,
                    'logp': (logp_full.detach() * valid_t).sum() / denom,
                }, weight=float(orig_m))
                if kl_val is not None:
                    acc.update({'kl_mean': kl_val}, weight=float(kl_tokens))
                elif ref_identical and kl_beta > 0.0:
                    acc.update({'kl_mean': torch.zeros((), dtype=torch.float32, device=device)}, weight=float(orig_m))
            else:
                logp_rows, policy_rows = logp_full[:orig_m], policy_full[:orig_m]
                counts = [m[1] for m in meta]
                loss = torch.zeros((), dtype=torch.float32, device=device)
                for (idx, cnt, actor_lp_np, w_np), logp, policy_logp in zip(
                    meta, logp_rows.split(counts), policy_rows.split(counts)
                ):
                    if cnt == 0:
                        continue
                    total_loss_tokens += cnt
                    chain = chains[idx]
                    role = chain.get('role')
                    ep_key = chain.get('episode')
                    token_scale = float(scales.get(ep_key, (1.0 / max(1, len(chains)), 0.0))[0])
                    adv = float(chain.get('advantage', 0.0))
                    is_ratio_free = role in RATIO_FREE_ROLES or bool(np.isnan(actor_lp_np).any())
                    if is_ratio_free:
                        actor_lp = logp.detach()
                    else:
                        actor_lp = torch.from_numpy(np.ascontiguousarray(actor_lp_np, dtype=np.float32)).to(device)
                    row_w = torch.from_numpy(np.ascontiguousarray(w_np, dtype=np.float32)).to(device)
                    if non_student_loss == 'full' and role in ('sd_teacher', 'replay', 'teacher', 'teacher_action'):
                        eff_policy_logp = logp
                    else:
                        eff_policy_logp = policy_logp

                    with torch.no_grad():
                        log_rho = logp.detach() - actor_lp
                        rho = log_rho.clamp(max=20.0).exp()
                        if role == 'teacher' and jolt_is_shaping == 'luffy':
                            p_stu = logp.detach().exp().float()
                            weight = p_stu / (p_stu + 0.1)
                        else:
                            tf = None if role in ('replay', 'sd_teacher') else tail_logp_floor
                            weight, _tail = _policy_weight(rho, actor_lp, adv, rho_cap, tf)
                        weight = weight * row_w
                        # Apply rl_think_weight & rl_post_think_share renorms when present
                        if rl_think_weight < 1.0 and think_close is not None and role not in ('sd_teacher', 'teacher', 'rrl'):
                            t_mask = torch.from_numpy(_chain_think_mask(chain, think_close)).to(device)
                            t_mul, a_mul = think_renorms.get(ep_key, (rl_think_weight, 1.0))
                            pg_weight = weight * torch.where(t_mask, float(t_mul), float(a_mul))
                        else:
                            pg_weight = weight

                    pg_loss = -(pg_weight * adv * eff_policy_logp).sum() * token_scale
                    loss = loss + pg_loss

                    ref = refs.get(idx)
                    kl_val = None
                    if ref is not None and kl_beta > 0.0 and role not in ('sd_teacher', 'replay', 'teacher'):
                        if ref.device != device:
                            ref = ref.to(device)
                        d_kl = ref - logp
                        kl_term_val = _kl_term(d_kl, kl_estimator) * row_w
                        loss = loss + (kl_beta * kl_term_val.sum() * token_scale)
                        kl_val = (torch.expm1(d_kl.detach().clamp(max=20.0)) - d_kl.detach()).mean()

                    step_metrics = {
                        'rho': rho.mean(),
                        'abs_log_rho': log_rho.abs().mean(),
                        'rho_capped': (rho > rho_cap).float().mean(),
                        'logp': logp.detach().mean(),
                    }
                    if kl_val is not None:
                        step_metrics['kl_mean'] = kl_val
                    acc.update(step_metrics, weight=float(cnt))

            if loss.requires_grad:
                loss.backward()
            if device.type == 'tpu':
                # Only synchronize & probe on the FIRST encounter of each (bucket_len, grad) shape,
                # on XL (>32k) batches, and on periodic report checkpoints. This keeps steady-state
                # TorchTPU async host->device pipelining full while still catching HBM OOMs immediately.
                shape_key = (int(ids_t.shape[0]), bool(loss.requires_grad))
                first_shape = shape_key not in verified_tpu_shapes
                is_xl = int(ids_t.shape[0]) > 32768
                report = bi <= 3 or bi % 25 == 0 or bi == n_batches
                if first_shape or is_xl or report:
                    synchronize_device(device)
                    if report:
                        _batch_loss_val = float(loss.detach().cpu().item())
                    if loss.requires_grad and (first_shape or is_xl or bi == n_batches):
                        _probe_p = next((p for p in learner.trainable_parameters() if p.grad is not None), None)
                        if _probe_p is not None:
                            _ = float(_probe_p.grad.detach().reshape(-1)[0].cpu().item())
                    verified_tpu_shapes.add(shape_key)
                    if report:
                        print(json.dumps({
                            'event': 'tpu_rl_phase',
                            'step': int(packet.step),
                            'phase': 'policy',
                            'done': bi,
                            'total': n_batches,
                            'bucket': int(ids_t.shape[0]),
                            'loss': round(_batch_loss_val, 4),
                            'elapsed_s': round(time.time() - t_pol, 1),
                        }), flush=True)
            bucket_len = int(ids_t.shape[0])
            forward_tokens += bucket_len
            padding_tokens += bucket_len - unpadded
            del ids_t, pos_t, tgt_t, h, h_head, logp_full, policy_full, loss, imports_d, inv_t
            if device.type == 'tpu' and bucket_len > lfm3_fast._TILED_ATTN_XL_LEN:
                gc.collect()

        synchronize_device(device)
        phase_s['policy_forward_backward'] = round(time.time() - t_pol, 3)
        chain_tokens = forward_tokens
        t_dec = time.time()
        # 3. Decision option-softmax + optional decision token KL
        decisions_trained = 0
        forwards = collections.defaultdict(list)
        for item in decisions:
            forwards[decision_forward_key(item['row'])].append(item)
        work['decision_forwards'] = len(forwards)
        for same in forwards.values():
            row = same[0]['row']
            prompt = np.asarray(row['prompt'], dtype=np.int64)
            options = row['options']
            sequences = []
            seq_owners = []
            for i, option in enumerate(options):
                nested = isinstance(option, list) and option and isinstance(option[0], (list, np.ndarray))
                for seq in option if nested else [option]:
                    sequences.append(seq)
                    seq_owners.append(i)
            for i, alternatives in enumerate(row.get('alternatives') or ()):
                for seq in alternatives:
                    sequences.append(seq)
                    seq_owners.append(i)
            # The final target is never an input to its own causal prediction.
            docs = [{'ids': np.concatenate((prompt, seq[:-1])), 'imports': row.get('imports'),
                     'sources': row.get('sources'), 'segs': [(len(prompt), len(seq), {'sample': seq})]}
                    for seq in sequences]
            d_ids, d_pos, d_tgt, d_lengths, d_imports, _, d_pos_np, orig_dm, unpadded = _build_batch_tensors(
                docs, list(range(len(docs))), device, passthrough=passthrough, fixed_blocks=fixed_blocks,
                model=model, static_buckets=use_static,
            )
            padded_dm = len(d_pos_np)
            d_own_raw = np.repeat(np.arange(len(sequences)), [len(s) for s in sequences])
            own_mask_np = np.zeros((len(sequences), padded_dm), dtype=np.float32)
            if orig_dm > 0:
                own_mask_np[d_own_raw, np.arange(orig_dm)] = 1.0
            own_mask_t = torch.from_numpy(own_mask_np).to(device)

            def _score_dec(adapters_arg, rows_arg):
                lfm3_fast.set_checkpointing(model, int(d_ids.shape[0]), cur_act, parameterization='lora+rows')
                dh = lfm3_fast.hidden(
                    model, d_ids, d_lengths, d_imports,
                    adapters=adapters_arg, trainable_rows=rows_arg,
                    fp8_base=learner.fp8_base, static_buckets=use_static, keep_padded=use_static,
                )
                d_inv_cpu = lfm3_fast.build_gather_inverse(
                    d_pos_np, int(dh.shape[0]), padded_len=padded_dm, orig_len=orig_dm,
                ) if (device.type == 'tpu' and torch.is_grad_enabled()) else None
                d_inv = None if d_inv_cpu is None else d_inv_cpu.to(device)
                tok_lp = -lfm3_fast.linear_nll(
                    lfm3_fast.gather_rows(dh, d_pos, d_inv), model.lm_head.weight, d_tgt,
                    trainable_rows=rows_arg, static_buckets=use_static,
                )
                seq_scores = own_mask_t.to(tok_lp.dtype) @ tok_lp
                return option_sequence_scores(seq_scores, seq_owners, len(options)), tok_lp

            ref_scores, ref_tok = (None, None)
            if reference_active and not ref_identical:
                with torch.no_grad():
                    ref_scores, ref_tok = _score_dec(
                        ref_bundles, ref_rows if ref_rows is not None else False
                    )
            scores, tok_lp = _score_dec(learner.bundles, learner.trainable_rows)
            terms = []
            for item in same:
                row = item['row']
                temp = float(row.get('temperature', 1.0))
                chosen = int(row['chosen'])
                logpi = torch.log_softmax(scores / temp, dim=0)[chosen]
                adv = float(item.get('advantage', 0.0))
                beh = float(row['behavior_logq']) if 'behavior_logq' in row else float(logpi.detach())
                dec_scale = float(scales.get(item.get('episode'), (0.0, 1.0 / max(1, len(decisions))))[1])
                with torch.no_grad():
                    log_rho_d = logpi.detach() - beh
                    rho_d = log_rho_d.clamp(max=20.0).exp()
                    w_d, _ = _policy_weight(
                        rho_d, torch.as_tensor(beh, device=device), adv, rho_cap, tail_logp_floor
                    )
                term = -(w_d * adv * logpi)
                if ref_scores is not None:
                    ref_logpi = torch.log_softmax(ref_scores / temp, dim=0)[chosen]
                    term = term + kl_beta * _kl_term(ref_logpi - logpi, kl_estimator)
                term = term * dec_scale
                if ref_tok is not None and decision_token_kl:
                    chosen_mask_np = np.zeros(padded_dm, dtype=np.float32)
                    for ti, o in enumerate(d_own_raw):
                        if seq_owners[int(o)] == chosen:
                            chosen_mask_np[ti] = 1.0
                    if chosen_mask_np.any():
                        chosen_mask_t = torch.from_numpy(chosen_mask_np).to(device)
                        ep_tok_scale = float(scales.get(item.get('episode'), (0.0, 0.0))[0])
                        d_tok_kl = (ref_tok - tok_lp) * chosen_mask_t
                        term = term + kl_beta * (_kl_term(d_tok_kl, kl_estimator) * chosen_mask_t).sum() * ep_tok_scale
                terms.append(term)
            term = sum(terms)
            term.backward()
            decisions_trained += len(same)
            forward_tokens += int(d_ids.shape[0])
            padding_tokens += int(d_ids.shape[0]) - unpadded
            if device.type == 'tpu':
                synchronize_device(device)
                if decisions_trained <= 5 or decisions_trained % 50 == 0 or decisions_trained == len(decisions):
                    _probe_p = next((p for p in learner.trainable_parameters() if p.grad is not None), None)
                    if _probe_p is not None:
                        _ = float(_probe_p.grad.detach().reshape(-1)[0].cpu().item())
                    print(json.dumps({
                        'event': 'tpu_rl_phase',
                        'step': int(packet.step),
                        'phase': 'decisions',
                        'done': decisions_trained,
                        'total': len(decisions),
                        'bucket': int(d_ids.shape[0]),
                        'term': round(float(term.detach().cpu().item()), 4),
                        'elapsed_s': round(time.time() - t_pol, 1),
                    }), flush=True)

        synchronize_device(device)
        phase_s['decision_forward_backward'] = round(time.time() - t_dec, 3)
        work.update(chain_forward_tokens=chain_tokens, decision_forward_tokens=forward_tokens - chain_tokens,
                    policy_batches=n_batches, pack_tokens=cur_pack, padding_tokens=padding_tokens)
        return forward_tokens, total_loss_tokens, decisions_trained, acc.flush()

    def _log_oom_retry(cur_plan, attempt, err_text):
        work['oom_retries'] += 1
        print(json.dumps({
            'event': 'tpu_rl_oom_retry',
            'step': int(packet.step),
            'attempt': int(attempt),
            'pack_tokens': int(cur_plan.pack_tokens),
            'activation_gib': float(cur_plan.activation_gib),
            'error': str(err_text)[:240],
        }), flush=True)

    forward_tokens, total_loss_tokens, decisions_trained, flushed = run_step_with_oom_retry(
        _run_step_body, learner, plan, on_retry=_log_oom_retry,
    )

    # 4. Data-scaled gradient clipping + AdamW step
    t_opt = time.time()
    parameters = learner.trainable_parameters()
    data_scale = _lr_data_scale(packet.step_data, lr_ref_spread)
    grad_scale = data_scale if data_scaled_gradient else 1.0
    if grad_scale != 1.0:
        with torch.no_grad():
            for p in parameters:
                if p.grad is not None:
                    p.grad.mul_(grad_scale)
    raw_norm = float(torch.nn.utils.clip_grad_norm_(parameters, clip).item())
    grad_norm_unscaled = raw_norm / max(grad_scale, 1e-12) if grad_scale > 0 else 0.0
    if not math.isfinite(raw_norm):
        optimizer.zero_grad(set_to_none=True)
        empty_cache(device)
        synchronize_device(device)
        return False, {
            'step': int(packet.step),
            'device': str(device),
            'static_buckets': use_static,
            'skipped_nonfinite': True,
            'grad_norm': repr(raw_norm),
            'forward_tokens': forward_tokens,
            'loss_tokens': total_loss_tokens,
            'phase_seconds': phase_s,
            'step_seconds': round(time.time() - t_start, 3),
        }

    fam_grads = learner.family_grad_norms()
    step_lr = lr_base * min(1.0, float(packet.step) / float(warmup)) * data_scale
    for g in optimizer.param_groups:
        g['lr'] = step_lr * float(g.get('lr_scale', 1.0))
    optimizer.step()
    optimizer.zero_grad(set_to_none=True)
    synchronize_device(device)
    phase_s['optimizer'] = round(time.time() - t_opt, 3)

    metrics = {
        'step': int(packet.step),
        'device': str(device),
        'static_buckets': use_static,
        'lr': step_lr,
        'data_scale': round(data_scale, 5),
        'grad_norm': round(grad_norm_unscaled, 5),
        'grad_norm_applied': round(min(raw_norm, clip), 5),
        'family_grad_norms': fam_grads,
        **work,
        'forward_tokens': int(forward_tokens),
        'loss_tokens': int(total_loss_tokens),
        'decisions_trained': int(decisions_trained),
        'peak_allocated_gib': round(peak_memory_allocated_gib(device), 2),
        'phase_seconds': phase_s,
        'step_seconds': round(time.time() - t_start, 3),
        **{k: round(float(v), 6) for k, v in flushed.items() if math.isfinite(float(v))},
    }
    return True, metrics


# ---------------------------------------------------------------------------
# Lightweight stdlib HTTP bridge (Colab TPU <-> DGX ControlMaster friendly)
# ---------------------------------------------------------------------------

RECOVERY_FILES = frozenset({
    'learner_manifest.json', 'optimizer_state.pt', 'rng_and_cursors.pt', 'trainer_state.pt',
    'adapter_factors_fp32.safetensors', 'ref_factors_fp32.safetensors',
})


def validate_remote_state(root: Path, *, expected_base: str) -> dict:
    manifest = json.loads((root / 'learner_manifest.json').read_text())
    if (manifest.get('objective_version') != 'natlang_grpo_disaggregated_v1'
            or manifest.get('base_weights_sha256') != expected_base or manifest.get('actor_only')):
        raise ValueError('Restore the remote learner checkpoint for this base, including optimizer and RNG.')
    required = RECOVERY_FILES - (set() if manifest['has_ref_factors'] else {'ref_factors_fp32.safetensors'})
    for name in required:
        if not (root / name).is_file():
            raise ValueError(f'Incomplete remote state. Restore {name} from the same step.')
    for name in required:
        if name.endswith('.pt') and sha256_file_hex(root / name) != manifest.get('recovery_sha256', {}).get(name):
            raise ValueError(f'Corrupt or unverified remote state. Restore {name} from the same step.')
    for name, digest in [('adapter_factors_fp32.safetensors', manifest['adapter_factors_sha256']),
                         ('ref_factors_fp32.safetensors', manifest['reference_policy_sha256'])]:
        if name in required and sha256_file_hex(root / name) != digest:
            raise ValueError(f'Corrupt learner state. Restore {name} from the same step.')
    return manifest


class DisaggregatedHTTPServer:
    """Thin HTTP server fronting a ``DisaggregatedExchange`` directory for remote GPU<->TPU transport."""

    def __init__(
        self,
        exchange: DisaggregatedExchange,
        *,
        host: str = '127.0.0.1',
        port: int = 8780,
        base_checkpoint_sha256: str = '',
        device_label: str = 'unknown',
        state_dir: Path | None = None,
        on_batch_submitted: Callable[[int], None] | None = None,
        status_provider: Callable[[], dict[str, Any]] | None = None,
    ):
        self.exchange = exchange
        self.base_checkpoint_sha256 = base_checkpoint_sha256
        self.device_label = device_label
        self._lock = threading.Lock()
        self.last_completed_step = 0
        self._on_batch_submitted = on_batch_submitted
        self._status_provider = status_provider

        parent = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):  # noqa: A002
                return

            def _send_json(self, code: int, payload: dict[str, Any]):
                body = json.dumps(payload).encode('utf-8')
                self.send_response(code)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):  # noqa: N802
                if self.path == '/health':
                    payload = {
                        'ok': True,
                        'device': parent.device_label,
                        'base_checkpoint_sha256': parent.base_checkpoint_sha256,
                        'last_completed_step': max(parent.exchange.list_result_steps(), default=parent.last_completed_step),
                        'recovery_state': state_dir is not None,
                        'pending_steps': parent.exchange.list_pending_steps(),
                    }
                    if parent._status_provider is not None:
                        try:
                            payload.update(parent._status_provider())
                        except Exception:
                            pass
                    self._send_json(200, payload)
                    return
                if state_dir is not None and self.path.startswith('/v1/rl/state/'):
                    name = self.path[len('/v1/rl/state/'):]
                    if name not in RECOVERY_FILES or not (state_dir / name).is_file():
                        self._send_json(404, {'error': 'missing state file'})
                        return
                    path = state_dir / name
                    with path.open('rb') as stream:
                        self.send_response(200)
                        self.send_header('Content-Length', str(os.fstat(stream.fileno()).st_size))
                        self.send_header('X-Content-SHA256', sha256_file_hex(path))
                        self.end_headers()
                        shutil.copyfileobj(stream, self.wfile, 1024 * 1024)
                    return
                if self.path.startswith('/v1/rl/result/'):
                    try:
                        step = int(self.path.rsplit('/', 1)[-1])
                    except ValueError:
                        self._send_json(400, {'error': 'invalid step'})
                        return
                    res_path = parent.exchange.result_manifest_path(step)
                    if not res_path.is_file():
                        self._send_json(202, {'status': 'pending', 'step': step})
                        return
                    self._send_json(200, json.loads(res_path.read_text()))
                    return
                if self.path.startswith('/v1/rl/factors/'):
                    parts = self.path[len('/v1/rl/factors/'):].split('/', 1)
                    if len(parts) != 2 or parts[1] not in ('policy_manifest.json', 'adapter_factors_fp32.safetensors'):
                        self._send_json(404, {'error': 'unknown factor asset'})
                        return
                    try:
                        step = int(parts[0])
                    except ValueError:
                        self._send_json(400, {'error': 'invalid step'})
                        return
                    target = parent.exchange.factors_dir(step) / parts[1]
                    if not target.is_file():
                        self._send_json(404, {'error': 'factors not found'})
                        return
                    data = target.read_bytes()
                    ctype = 'application/json' if parts[1].endswith('.json') else 'application/octet-stream'
                    self.send_response(200)
                    self.send_header('Content-Type', ctype)
                    self.send_header('Content-Length', str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                self._send_json(404, {'error': 'not found'})

            def do_POST(self):  # noqa: N802
                if self.path != '/v1/rl/batch':
                    self._send_json(404, {'error': 'not found'})
                    return
                length = int(self.headers.get('Content-Length', '0'))
                codec = self.headers.get('X-Natlang-Codec', 'zstd')
                raw = self.rfile.read(length)
                try:
                    packet = deserialize_batch_bytes(raw, codec)
                    if parent.base_checkpoint_sha256 and packet.base_checkpoint_sha256 != parent.base_checkpoint_sha256:
                        self._send_json(409, {
                            'error': 'base_checkpoint_sha256 mismatch',
                            'expected': parent.base_checkpoint_sha256,
                            'got': packet.base_checkpoint_sha256,
                        })
                        return
                    with parent._lock:
                        manifest = parent.exchange.submit_batch(packet)
                    if parent._on_batch_submitted is not None:
                        try:
                            parent._on_batch_submitted(int(packet.step))
                        except Exception:
                            pass
                    self._send_json(200, {'ok': True, 'manifest': manifest})
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)})

        self.httpd = http.server.ThreadingHTTPServer((host, int(port)), Handler)
        self.thread: threading.Thread | None = None

    @property
    def url(self) -> str:
        host, port = self.httpd.server_address
        return f'http://{host}:{port}'

    def start(self) -> str:
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        return self.url

    def stop(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()


class DisaggregatedHTTPClient:
    """GPU rollout coordinator client talking to a remote TPU learner's ``DisaggregatedHTTPServer``."""

    def __init__(self, base_url: str, *, timeout_s: float = 300.0):
        self.base_url = base_url.rstrip('/')
        self.timeout_s = float(timeout_s)

    def health(self) -> dict[str, Any]:
        with urllib.request.urlopen(f'{self.base_url}/health', timeout=30) as resp:
            return json.loads(resp.read().decode('utf-8'))

    def submit_batch(self, packet: RolloutBatchPacket) -> dict[str, Any]:
        blob, codec = serialize_batch_bytes(packet)
        last_err: Exception | None = None
        for attempt in range(5):
            req = urllib.request.Request(
                f'{self.base_url}/v1/rl/batch',
                data=blob,
                headers={
                    'Content-Type': 'application/octet-stream',
                    'X-Natlang-Codec': codec,
                    'X-Natlang-Step': str(packet.step),
                },
                method='POST',
            )
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                    return json.loads(resp.read().decode('utf-8'))
            except urllib.error.HTTPError as err:
                if err.code < 500:
                    raise
                last_err = err
            except (urllib.error.URLError, http.client.HTTPException, TimeoutError, ConnectionError, OSError) as err:
                last_err = err
            time.sleep(min(15.0, 2.0 ** attempt))
        assert last_err is not None
        raise last_err

    def wait_for_result(
        self,
        step: int,
        *,
        expected_base_sha: str | None = None,
        timeout_s: float = 0.0,
        poll_s: float = 1.0,
        stop_event: threading.Event | None = None,
    ) -> LearnerStepResult:
        deadline = (time.time() + float(timeout_s)) if (timeout_s is not None and float(timeout_s) > 0) else None
        url = f'{self.base_url}/v1/rl/result/{int(step)}'
        while True:
            if stop_event is not None and stop_event.is_set():
                raise InterruptedError(f'stopped waiting for remote learner step {step}')
            try:
                with urllib.request.urlopen(url, timeout=60) as resp:
                    if resp.status == 200:
                        res = LearnerStepResult.from_dict(json.loads(resp.read().decode('utf-8')))
                        if expected_base_sha and res.base_checkpoint_sha256 != expected_base_sha:
                            raise ValueError(
                                f'step {step} base_checkpoint_sha256 mismatch: {res.base_checkpoint_sha256} != {expected_base_sha}'
                            )
                        return res
            except urllib.error.HTTPError as err:
                if err.code != 202 and err.code < 500:
                    raise
            except (urllib.error.URLError, http.client.HTTPException, TimeoutError, ConnectionError, OSError):
                # Transient learner restart or SSH tunnel blip: keep polling until deadline.
                pass
            if deadline is not None and time.time() >= deadline:
                raise TimeoutError(f'timed out waiting {timeout_s:.1f}s for remote learner step {step}')
            if stop_event is not None:
                stop_event.wait(poll_s)
            else:
                time.sleep(poll_s)

    def download_recovery(self, result: LearnerStepResult, root: Path) -> None:
        # A step is immutable. A failed transfer leaves the prior checkpoint untouched.
        root.mkdir(parents=True, exist_ok=True)
        dest = root / f'step-{result.step:05d}'
        stage = root / f'.download-{uuid.uuid4().hex}'
        stage.mkdir()
        try:
            if not dest.exists():
                for name in ['learner_manifest.json', *sorted(RECOVERY_FILES - {'learner_manifest.json'})]:
                    if name == 'ref_factors_fp32.safetensors' and not manifest['has_ref_factors']:
                        continue
                    if name == 'ref_factors_fp32.safetensors':
                        previous = root / f'step-{result.step - 1:05d}' / name
                        if previous.is_file() and sha256_file_hex(previous) == manifest['reference_policy_sha256']:
                            shutil.copyfile(previous, stage / name)
                            continue
                    url = f'{self.base_url}/v1/rl/state/{name}'
                    with urllib.request.urlopen(url, timeout=self.timeout_s) as response:
                        with (stage / name).open('wb') as out:
                            shutil.copyfileobj(response, out, 1024 * 1024)
                        if sha256_file_hex(stage / name) != response.headers.get('X-Content-SHA256'):
                            raise ValueError(f'Incomplete transfer of {name}. Retry the learner state download.')
                    if name == 'learner_manifest.json':
                        manifest = json.loads((stage / name).read_text())
            manifest = validate_remote_state(dest if dest.exists() else stage, expected_base=result.base_checkpoint_sha256)
            if (manifest['learner_step'] != result.step
                    or manifest['effective_policy_sha256'] != result.effective_policy_sha256):
                raise ValueError('Downloaded learner state does not match the step result.')
            if not dest.exists():
                os.replace(stage, dest)
            for old in sorted(root.glob('step-[0-9][0-9][0-9][0-9][0-9]'))[:-2]:
                shutil.rmtree(old)
        finally:
            shutil.rmtree(stage, ignore_errors=True)

    def download_factors(self, step: int, dest_dir: str | Path, *, recovery: Path | None = None) -> Path:
        """Download and checksum-verify a step's compact FP32 LoRA factor bundle into ``dest_dir``."""
        dest = Path(dest_dir)
        dest.parent.mkdir(parents=True, exist_ok=True)
        stage = dest.parent / f'.{dest.name}.dl-{uuid.uuid4().hex[:8]}'
        stage.mkdir(parents=True, exist_ok=True)
        try:
            for filename in ('policy_manifest.json', 'adapter_factors_fp32.safetensors'):
                if recovery is not None and filename == 'adapter_factors_fp32.safetensors':
                    manifest = json.loads((stage / 'policy_manifest.json').read_text())
                    if sha256_file_hex(recovery / filename) == manifest['adapter_factors_sha256']:
                        shutil.copyfile(recovery / filename, stage / filename)
                        continue
                url = f'{self.base_url}/v1/rl/factors/{int(step)}/{filename}'
                last_err: Exception | None = None
                for attempt in range(5):
                    try:
                        with urllib.request.urlopen(url, timeout=self.timeout_s) as resp:
                            (stage / filename).write_bytes(resp.read())
                        last_err = None
                        break
                    except urllib.error.HTTPError as err:
                        if err.code < 500:
                            raise
                        last_err = err
                    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, ConnectionError, OSError) as err:
                        last_err = err
                    time.sleep(min(15.0, 2.0 ** attempt))
                if last_err is not None:
                    raise last_err
            manifest = json.loads((stage / 'policy_manifest.json').read_text())
            if manifest.get('schema') != FACTOR_EXPORT_SCHEMA:
                raise ValueError(f'unexpected factor manifest schema {manifest.get("schema")!r}')
            actual_sha = sha256_file_hex(stage / 'adapter_factors_fp32.safetensors')
            if actual_sha != manifest.get('adapter_factors_sha256'):
                raise ValueError(
                    f'downloaded factor checksum mismatch: {actual_sha} != {manifest.get("adapter_factors_sha256")}'
                )
            if dest.exists():
                shutil.rmtree(dest)
            os.replace(stage, dest)
            return dest
        except BaseException:
            shutil.rmtree(stage, ignore_errors=True)
            raise


# ---------------------------------------------------------------------------
# Idle-triggered shared-weight TPU inference actor, collector supervision, and GCS sync
# ---------------------------------------------------------------------------


class _LiveLoRALinear(nn.Module):
    """Zero-copy wrapper over a frozen base ``nn.Linear`` adding a live ``Lfm3Learner`` LoRA factor leaf.

    Shares ``original.weight`` in place (zero base-weight duplication) and reads ``leaf.a`` / ``leaf.b``
    directly during idle inference. Removed cleanly before every training step so ``lfm3_fast`` sees
    the exact original ``nn.Linear`` modules.
    """

    def __init__(self, original: nn.Linear, leaf):
        super().__init__()
        object.__setattr__(self, 'original', original)
        self.register_parameter('weight', original.weight)
        self.register_parameter('bias', original.bias)
        self.in_features = original.in_features
        self.out_features = original.out_features
        self._leaf = leaf

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out = F.linear(x, self.original.weight, self.original.bias)
        leaf = self._leaf
        if leaf is None:
            return out
        a = leaf.a.detach()
        b = leaf.b.detach()
        scale = float(leaf.scale)
        if x.dtype == torch.float32:
            low = F.linear(F.linear(x, a.to(x.dtype)), b.to(x.dtype))
            return out + scale * low
        low = F.linear(F.linear(x, a.to(x.dtype)), b.to(x.dtype))
        return (out.float() + scale * low.float()).to(x.dtype)


class IdleActorGate:
    """Thread-safe reader-writer preemption gate between TPU training and idle inference.

    - While paused for training (``accepting=False``), ``try_enter()`` returns ``None`` immediately
      so HTTP handlers reject inference requests with HTTP 503 ``{"busy": "training"}``.
    - On ``preempt_gate()``, closes admission atomically, cancels every in-flight ``GenerationRequest``,
      and waits until ``active_requests == 0`` so zero inference threads touch the shared model or HBM.
    """

    def __init__(self):
        self._cond = threading.Condition(threading.Lock())
        self._accepting = False
        self._next_token = 1
        self._active: dict[int, Any] = {}
        self._step = 0
        self._effective_policy_sha256 = ''
        self._activations = 0
        self._preemptions = 0

    @property
    def is_active(self) -> bool:
        with self._cond:
            return self._accepting

    def try_enter(self) -> int | None:
        with self._cond:
            if not self._accepting:
                return None
            token = self._next_token
            self._next_token += 1
            self._active[token] = None
            return token

    def register_request(self, token: int, request: Any) -> None:
        with self._cond:
            if token in self._active:
                self._active[token] = request
                if not self._accepting:
                    request.cancelled = True

    def leave(self, token: int) -> None:
        with self._cond:
            self._active.pop(token, None)
            if not self._active:
                self._cond.notify_all()

    def activate_gate(self, *, step: int, effective_policy_sha256: str) -> None:
        with self._cond:
            self._step = int(step)
            self._effective_policy_sha256 = str(effective_policy_sha256)
            self._accepting = True
            self._activations += 1
            self._cond.notify_all()

    def preempt_gate(self, *, timeout_s: float = 30.0) -> dict[str, Any]:
        with self._cond:
            was_active = self._accepting
            self._accepting = False
            in_flight = len(self._active)
            for req in self._active.values():
                if req is not None:
                    req.cancelled = True
            deadline = time.monotonic() + max(0.1, float(timeout_s))
            while self._active:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                self._cond.wait(timeout=min(0.25, remaining))
            if was_active:
                self._preemptions += 1
            return {
                'was_active': was_active,
                'cancelled_in_flight': in_flight,
                'remaining_active': len(self._active),
            }

    def health_payload(self) -> dict[str, Any]:
        with self._cond:
            return {
                'status': 'ok',
                'ready': self._accepting,
                'state': 'idle_ready' if self._accepting else 'training',
                'busy': None if self._accepting else 'training',
                'active_requests': len(self._active),
                'learner_step': self._step,
                'effective_policy_sha256': self._effective_policy_sha256,
                'activations': self._activations,
                'preemptions': self._preemptions,
            }


class SharedWeightLearnerActor:
    """Preemptible OpenAI/NatLang HTTP actor sharing ``Lfm3Learner``'s live in-memory weights.

    Zero copy of the frozen BF16 base weights: wraps ``learner.model`` directly in ``Lfm3PortBackbone`` +
    ``SharedStateModel`` + ``serve.engine.Engine``, applying ``learner.bundles`` via ``_LiveLoRALinear``
    and syncing ``learner.trainable_rows`` in place whenever the learner enters idle mode.

    Starts paused (HTTP 503 ``{"busy": "training"}``) until ``activate()`` is called, and strictly
    flushes all KV/prefix caches + uninstalls wrappers + frees device cache on ``preempt_for_training()``.
    """

    def __init__(
        self,
        learner: Lfm3Learner,
        tokenizer,
        *,
        base_checkpoint_sha256: str,
        host: str = '127.0.0.1',
        port: int = 8781,
        store_dir: str | Path | None = None,
        prefix_cache_gb: float = 0.0,
        fixed_capacity_kv: bool | None = None,
        static_kv_buckets: tuple[int, ...] | None = None,
        model_name: str = 'natlang-rl',
    ):
        from ..data.text_corpus import tokenizer_fingerprint
        from ..model.lfm2_port import ControlTokens
        from ..model.lfm3_port import Lfm3PortBackbone
        from ..model.native_model import native_tensor_identity
        from ..model.shared_state import RoleTokens, SharedStateModel, provision_role_tokenizer
        from ..serve import configure_native_prefix_cache
        from ..serve.engine import Engine
        from ..serve.http import serve as serve_http
        from ..serve.store import TensorStore

        self.learner = learner
        self.tokenizer = tokenizer
        self.base_checkpoint_sha256 = str(base_checkpoint_sha256)
        self.gate = IdleActorGate()
        self._lifecycle_lock = threading.Lock()
        self._installed_wrappers: list[tuple[nn.Module, str, nn.Module]] = []

        # Resolve role markers & token overrides from the learner without resizing or duplicating base weights.
        state_cfg = (learner.state or {}).get('model_config') or {}
        if learner.trainable_rows is not None and len(learner.trainable_rows.marker_ids) == 4:
            marker_ids = tuple(int(i) for i in learner.trainable_rows.marker_ids)
        elif len(state_cfg.get('marker_ids') or ()) == 4:
            marker_ids = tuple(int(i) for i in state_cfg['marker_ids'])
        else:
            marker_ids = provision_role_tokenizer(tokenizer)
        roles = RoleTokens(*marker_ids)

        if learner.trainable_rows is not None and learner.trainable_rows.override_ids:
            override_ids = tuple(int(i) for i in learner.trainable_rows.override_ids)
        else:
            override_ids = tuple(int(i) for i in (state_cfg.get('token_override_ids') or ()))

        # Wrap learner.model directly — ZERO copy of base BF16 weights!
        port_backbone = Lfm3PortBackbone(
            learner.model,
            ControlTokens(roles.produce_open, roles.produce_close),
            fast=True,
            markers=False,
        )
        if fixed_capacity_kv is not None:
            port_backbone.fixed_capacity_kv = bool(fixed_capacity_kv)
        elif learner.device.type == 'tpu':
            port_backbone.fixed_capacity_kv = True
        if static_kv_buckets is not None:
            port_backbone.static_kv_buckets = tuple(int(b) for b in static_kv_buckets)

        embed_dtype = learner.model.model.embed_tokens.weight.dtype
        shared_model = SharedStateModel(
            port_backbone,
            marker_ids=roles.ids,
            rank=int(state_cfg.get('rank') or 4),
            token_override_ids=override_ids,
            token_override_dtype=embed_dtype,
            sparse_row_dtype=embed_dtype,
            adapter_dtype=embed_dtype,
        )
        shared_model.eval()
        for p in shared_model.parameters():
            p.requires_grad_(False)

        model_config = {
            **state_cfg,
            'architecture': str(getattr(port_backbone.config, 'model_type', 'lfm3')),
            'tokenizer_fingerprint': state_cfg.get('tokenizer_fingerprint') or tokenizer_fingerprint(tokenizer),
            'marker_ids': list(roles.ids),
            'sparse_row_dtype': str(shared_model.input_rows.dtype),
            **({'token_override_ids': list(override_ids), 'token_override_dtype': str(shared_model.extra_input_rows.dtype)}
               if override_ids else {}),
        }
        # Strip precision-profile keys that belong to saved checkpoints rather than the live learner view.
        for drop_key in ('native_ordinary_precision', 'native_norm_execution', 'native_shared_execution',
                         'native_linear_precision', 'native_attention_precision'):
            model_config.pop(drop_key, None)

        identity = native_tensor_identity(shared_model, model_config, checkpoint_sha256=self.base_checkpoint_sha256)
        store = TensorStore(Path(store_dir)) if store_dir is not None else TensorStore()
        engine = Engine(
            port_backbone,
            tokenizer,
            store,
            f"native-state/{model_config['architecture']}",
            model_name=model_name,
            device=str(learner.device),
            shared_model=shared_model,
            role_tokens=roles,
            model_config=model_config,
            checkpoint_sha256=identity['checkpoint_sha256'],
            embedding_weight_sha256=identity['embedding_weight_sha256'],
        )
        engine.native_identity = identity
        engine.rl_policy_binding = {
            'schema': 'natlang.rl-policy-binding/2',
            'checkpoint_sha256': self.base_checkpoint_sha256,
            'effective_policy_sha256': learner.effective_policy_sha256(self.base_checkpoint_sha256),
            'policy_version': 0,
            'communication': 'native-state',
            'native_identity': dict(identity),
            'shared_weight_idle_actor': True,
        }
        if prefix_cache_gb and float(prefix_cache_gb) > 0:
            configure_native_prefix_cache(engine, budget_gb=float(prefix_cache_gb))
        engine.start()

        self.port = port_backbone
        self.shared_model = shared_model
        self.engine = engine
        self.httpd = serve_http(engine, host=host, port=int(port), request_gate=self.gate)
        self._http_thread: threading.Thread | None = None

    @property
    def url(self) -> str:
        host, port = self.httpd.server_address
        return f'http://{host}:{port}'

    @property
    def is_active(self) -> bool:
        return self.gate.is_active

    def start(self) -> str:
        self._http_thread = threading.Thread(
            target=self.httpd.serve_forever, name='tpu-idle-actor-http', daemon=True
        )
        self._http_thread.start()
        return self.url

    def _install_lora_wrappers(self) -> int:
        installed = 0
        for param_name, (layer_idx, _kind, short_name) in sorted(self.learner.target_map.items()):
            leaf = getattr(self.learner.bundles[layer_idx], short_name, None)
            module_path = param_name[:-len('.weight')] if param_name.endswith('.weight') else param_name
            parent_name, _, child_name = module_path.rpartition('.')
            parent = self.learner.model.get_submodule(parent_name) if parent_name else self.learner.model
            current = parent._modules[child_name]
            if isinstance(current, _LiveLoRALinear):
                current._leaf = leaf
            else:
                self._installed_wrappers.append((parent, child_name, current))
                parent._modules[child_name] = _LiveLoRALinear(current, leaf)
            installed += 1
        return installed

    def _uninstall_lora_wrappers(self) -> int:
        count = len(self._installed_wrappers)
        for parent, child_name, original in reversed(self._installed_wrappers):
            parent._modules[child_name] = original
        self._installed_wrappers.clear()
        return count

    @torch.no_grad()
    def sync_live_weights(self, *, step: int | None = None, effective_policy_sha256: str | None = None) -> dict[str, Any]:
        """Sync live ``Lfm3Learner`` trainable rows & LoRA factor references into the shared inference view."""
        if self.learner.trainable_rows is not None:
            tr = self.learner.trainable_rows
            id_to_idx = {int(tid): i for i, tid in enumerate(tr.token_ids.tolist())}
            rows_data = tr.rows.detach()
            for slot, mid in enumerate(self.shared_model.marker_ids):
                idx = id_to_idx.get(int(mid))
                if idx is not None:
                    self.shared_model.input_rows.data[slot].copy_(
                        rows_data[idx].to(device=self.shared_model.input_rows.device,
                                          dtype=self.shared_model.input_rows.dtype)
                    )
            if self.shared_model.token_override_ids:
                for slot, oid in enumerate(self.shared_model.token_override_ids):
                    idx = id_to_idx.get(int(oid))
                    if idx is not None:
                        self.shared_model.extra_input_rows.data[slot].copy_(
                            rows_data[idx].to(device=self.shared_model.extra_input_rows.device,
                                              dtype=self.shared_model.extra_input_rows.dtype)
                        )
        wrapped = self._install_lora_wrappers()
        self.learner.model.eval()
        self.shared_model.eval()
        sha = effective_policy_sha256 or self.learner.effective_policy_sha256(self.base_checkpoint_sha256)
        if self.engine.prefix_cache is not None:
            self.engine.prefix_cache.clear()
        if isinstance(getattr(self.engine, 'rl_policy_binding', None), dict):
            self.engine.rl_policy_binding['effective_policy_sha256'] = sha
            if step is not None:
                self.engine.rl_policy_binding['policy_version'] = int(step)
        return {'wrapped_projections': wrapped, 'effective_policy_sha256': sha}

    def activate(self, *, step: int, effective_policy_sha256: str | None = None) -> dict[str, Any]:
        """Sync live learner weights in place and open the idle actor HTTP gate."""
        with self._lifecycle_lock:
            sync_info = self.sync_live_weights(step=step, effective_policy_sha256=effective_policy_sha256)
            self.gate.activate_gate(step=step, effective_policy_sha256=sync_info['effective_policy_sha256'])
            return {'url': self.url, 'step': int(step), **sync_info}

    def preempt_for_training(self, *, drain_timeout_s: float = 30.0) -> dict[str, Any]:
        """Pause HTTP inference, drain in-flight requests, flush all KV/prefix caches, and unwrap LoRA modules."""
        with self._lifecycle_lock:
            gate_info = self.gate.preempt_gate(timeout_s=drain_timeout_s)
            # Ensure the engine scheduler thread has exited any in-progress forward round.
            deadline = time.monotonic() + max(0.5, float(drain_timeout_s))
            while (self.engine._active or self.engine._waiting) and time.monotonic() < deadline:
                for seq in list(self.engine._active) + list(self.engine._waiting):
                    seq.request.cancelled = True
                time.sleep(0.01)
            with self.engine.native_execution_lock:
                cache_info = self.engine.release_inference_caches()
                unwrapped = self._uninstall_lora_wrappers()
            gc.collect()
            empty_cache(self.learner.device)
            synchronize_device(self.learner.device)
            return {**gate_info, **cache_info, 'wrappers_removed': unwrapped}

    def status(self) -> dict[str, Any]:
        return {'url': self.url, **self.gate.health_payload()}

    def stop(self) -> None:
        try:
            self.preempt_for_training(drain_timeout_s=10.0)
        finally:
            self.httpd.shutdown()
            self.httpd.server_close()
            self.engine.stop()


class StandaloneCollectorSupervisor:
    """Supervises an optional local rollout collector subprocess launched when the TPU learner goes idle."""

    def __init__(self, cmd: str, *, log_path: Path, restart_backoff_s: float = 5.0):
        self.cmd = str(cmd)
        self.log_path = Path(log_path)
        self.restart_backoff_s = float(restart_backoff_s)
        self._proc: subprocess.Popen | None = None
        self._log_handle = None
        self._last_start = 0.0
        self._restarts = 0
        self._last_exit_code: int | None = None

    def is_running(self) -> bool:
        if self._proc is None:
            return False
        rc = self._proc.poll()
        if rc is not None:
            self._last_exit_code = int(rc)
            self._proc = None
            if self._log_handle is not None:
                try:
                    self._log_handle.close()
                except OSError:
                    pass
                self._log_handle = None
            return False
        return True

    def ensure_running(self) -> bool:
        if self.is_running():
            return False
        now = time.monotonic()
        if self._last_start > 0 and (now - self._last_start) < self.restart_backoff_s:
            return False
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        self._log_handle = self.log_path.open('a')
        self._proc = subprocess.Popen(
            ['bash', '-lc', self.cmd],
            stdout=self._log_handle,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        if self._last_start > 0:
            self._restarts += 1
        self._last_start = now
        return True

    def status(self) -> dict[str, Any]:
        running = self.is_running()
        return {
            'running': running,
            'pid': int(self._proc.pid) if running and self._proc is not None else None,
            'restarts': self._restarts,
            'last_exit_code': self._last_exit_code,
            'log_path': str(self.log_path),
        }

    def stop(self, *, timeout_s: float = 10.0) -> None:
        if self._proc is not None:
            proc = self._proc
            self._proc = None
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except OSError:
                try:
                    proc.terminate()
                except OSError:
                    pass
            try:
                proc.wait(timeout=timeout_s)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
                except OSError:
                    proc.kill()
        if self._log_handle is not None:
            try:
                self._log_handle.close()
            except OSError:
                pass
            self._log_handle = None


def _default_gcs_cp_prefix() -> list[str]:
    if shutil.which('gcloud'):
        return ['gcloud', 'storage', 'cp']
    if shutil.which('gsutil'):
        return ['gsutil', 'cp']
    raise FileNotFoundError('neither `gcloud` nor `gsutil` is installed in PATH for --gcs-sync-uri')


def _resolve_gcs_project() -> str | None:
    for env_key in ('GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'CLOUDSDK_CORE_PROJECT'):
        val = (os.environ.get(env_key) or '').strip()
        if val:
            return val
    adc_path = (os.environ.get('GOOGLE_APPLICATION_CREDENTIALS') or '').strip()
    if adc_path and Path(adc_path).is_file():
        try:
            payload = json.loads(Path(adc_path).read_text())
            for key in ('quota_project_id', 'project_id'):
                val = str(payload.get(key) or '').strip()
                if val:
                    return val
        except Exception:
            pass
    return None


def _make_gcs_uploader(runner: Callable[[list[str]], Any] | None) -> Callable[[Path, str], None]:
    """Return a ``(src, gs_dst) -> None`` uploader preferring ADC ``google.cloud.storage`` when available."""
    if runner is not None:
        cp_prefix = ['gcloud', 'storage', 'cp']
        return lambda src, dst: runner([*cp_prefix, str(src), dst])
    try:
        from google.cloud import storage as gcs_storage  # type: ignore[import-not-found]
    except ImportError:
        cp_prefix = _default_gcs_cp_prefix()
        return lambda src, dst: subprocess.run([*cp_prefix, str(src), dst], check=True, capture_output=True, text=True)

    project = _resolve_gcs_project()
    try:
        client = gcs_storage.Client(project=project) if project else gcs_storage.Client()
    except Exception as sdk_exc:
        try:
            cp_prefix = _default_gcs_cp_prefix()
        except FileNotFoundError:
            raise sdk_exc
        return lambda src, dst: subprocess.run([*cp_prefix, str(src), dst], check=True, capture_output=True, text=True)

    def _upload_sdk(src: Path, dst: str) -> None:
        remainder = dst[len('gs://'):]
        bucket_name, _, blob_name = remainder.partition('/')
        if not bucket_name or not blob_name:
            raise ValueError(f'Invalid GCS destination URI: {dst!r}')
        client.bucket(bucket_name).blob(blob_name).upload_from_filename(str(src))

    return _upload_sdk


def sync_step_to_gcs(
    gcs_uri: str,
    *,
    state_dir: Path,
    factors_dir: Path,
    step: int,
    effective_policy_sha256: str,
    retries: int = 3,
    runner: Callable[[list[str]], Any] | None = None,
) -> dict[str, Any]:
    """Atomically mirror ``learner-state`` and latest adapter factors to GCS (manifests & receipt last).

    Upload order ensures readers never observe a partial step:
    1. Binary state files -> ``{gcs_uri}/learner-state/step-{step:06d}/`` and ``.../latest/``
    2. ``learner_manifest.json`` last in both destinations
    3. ``adapter_factors_fp32.safetensors`` then ``policy_manifest.json`` -> ``{gcs_uri}/factors/step-{step:06d}/``
    4. Atomic receipt ``{gcs_uri}/latest_step.json`` last.
    """
    uri = str(gcs_uri).rstrip('/')
    if not uri.startswith('gs://') or len(uri) <= len('gs://'):
        raise ValueError(f'gcs_sync_uri must start with gs://, got {gcs_uri!r}')

    upload_one = _make_gcs_uploader(runner)

    def _upload_file(src: Path, dst: str) -> None:
        last_err: Exception | None = None
        for attempt in range(max(1, int(retries))):
            try:
                upload_one(src, dst)
                return
            except Exception as err:
                last_err = err
                if attempt + 1 < retries:
                    time.sleep(min(5.0, 0.5 * (2 ** attempt)))
        assert last_err is not None
        raise last_err

    state_root = Path(state_dir)
    factors_root = Path(factors_dir)
    step_tag = f'step-{int(step):06d}'
    state_step_uri = f'{uri}/learner-state/{step_tag}'
    state_latest_uri = f'{uri}/learner-state/latest'
    factors_step_uri = f'{uri}/factors/{step_tag}'

    uploaded: list[str] = []
    # Upload non-manifest state files first, learner_manifest.json last (commit marker).
    state_files = sorted(p for p in state_root.iterdir() if p.is_file() and p.name != 'learner_manifest.json')
    manifest_file = state_root / 'learner_manifest.json'
    if manifest_file.is_file():
        state_files.append(manifest_file)
    for dest_base in (state_step_uri, state_latest_uri):
        for src in state_files:
            dst = f'{dest_base}/{src.name}'
            _upload_file(src, dst)
            uploaded.append(dst)

    # Upload factor safetensors first, policy_manifest.json last.
    if factors_root.is_dir():
        factor_files = sorted(p for p in factors_root.iterdir() if p.is_file() and p.name != 'policy_manifest.json')
        f_manifest = factors_root / 'policy_manifest.json'
        if f_manifest.is_file():
            factor_files.append(f_manifest)
        for src in factor_files:
            dst = f'{factors_step_uri}/{src.name}'
            _upload_file(src, dst)
            uploaded.append(dst)

    receipt = {
        'schema': 'natlang.tpu-rl-gcs-sync/1',
        'step': int(step),
        'effective_policy_sha256': str(effective_policy_sha256),
        'state_uri': state_step_uri,
        'state_latest_uri': state_latest_uri,
        'factors_uri': factors_step_uri,
        'synced_at': time.time(),
    }
    receipt_uri = f'{uri}/latest_step.json'
    with tempfile.TemporaryDirectory(prefix='natlang-gcs-receipt-') as tmpd:
        receipt_path = Path(tmpd) / 'latest_step.json'
        receipt_path.write_text(json.dumps(receipt, indent=2) + '\n')
        _upload_file(receipt_path, receipt_uri)
        uploaded.append(receipt_uri)
    return {**receipt, 'receipt_uri': receipt_uri, 'uploaded_count': len(uploaded)}


__all__ = [
    'BATCH_SCHEMA',
    'RESULT_SCHEMA',
    'DisaggregatedExchange',
    'DisaggregatedHTTPClient',
    'DisaggregatedHTTPServer',
    'IdleActorGate',
    'LearnerStepResult',
    'RolloutBatchPacket',
    'SharedWeightLearnerActor',
    'StandaloneCollectorSupervisor',
    'deserialize_batch_bytes',
    'execute_disaggregated_rl_step',
    'serialize_batch_bytes',
    'sync_step_to_gcs',
]
