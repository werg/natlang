"""Mode-P T3 Compiled-Site Serving Bridge (`plans/NATLANG_COMPILER.md` §5–§6, T3).

Unblocks T3 immediately on Mode-P (`soft:instructions` + `xs` adapter), which already passes 32/32
real-weights parity on SGLang and llama-server (`check_compiled_site_parity.py`). Loads any saved T2
`learner-state.pt` (`CompiledSiteHead` + optional `LearnedBankBasis` + optional Live-KB writer/store),
compiles call sites on demand via `PerCallNeuralHKBCompiler` with exact provenance caching, and serves
`POST /v1/natlang/compile-site` matching `ts-host`'s `compiler.jit.compile` (`createHttpJitCompiler`) contract.
"""
from __future__ import annotations

import argparse
from collections import OrderedDict
from concurrent.futures import Future
from datetime import datetime, timezone
import math
try:
    import fcntl
except ImportError:  # pragma: no cover - non-POSIX fallback
    fcntl = None
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import queue
import threading
import torch

from ..common.hashing import sha256_file_hex
from .compiled_site import (
    CompiledSiteConfig,
    CompiledSiteHead,
    create_compiler_adapter,
    create_learned_compiler_basis,
)
from .per_call_hkb import PerCallCompileRequest, PerCallNeuralHKBCompiler


def _sqlite_file_stamp(path: Path) -> tuple[int, int, int, int]:
    """Return ``(db_mtime_ns, db_size, wal_mtime_ns, wal_size)`` for fast external-write detection."""
    def _stat_one(p: Path) -> tuple[int, int]:
        try:
            st = p.stat()
            return int(st.st_mtime_ns), int(st.st_size)
        except OSError:
            return 0, 0
    db_m, db_s = _stat_one(path)
    wal_m, wal_s = _stat_one(Path(f'{path}-wal'))
    return db_m, db_s, wal_m, wal_s


def _sqlite_data_version(kb) -> int:
    """Query SQLite ``PRAGMA data_version`` (increments whenever another connection commits a write)."""
    try:
        row = kb.kb.conn.execute('PRAGMA data_version').fetchone()
        return int(row[0]) if row else 0
    except Exception:
        return 0


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name, '').strip().lower()
    if not raw:
        return default
    if raw in ('1', 'true', 'on', 'yes'):
        return True
    if raw in ('0', 'false', 'off', 'no'):
        return False
    return default


_JSONL_APPEND_THREAD_LOCK = threading.Lock()


def _append_jsonl_atomic(path: Path, payload: dict) -> None:
    """Append one JSONL line safely across concurrent threads and processes using flock + O_APPEND."""
    path.parent.mkdir(parents=True, exist_ok=True)
    line = (json.dumps(payload, sort_keys=True, ensure_ascii=False) + '\n').encode('utf-8')
    flags = os.O_CREAT | os.O_RDWR | os.O_APPEND
    with _JSONL_APPEND_THREAD_LOCK:
        fd = os.open(str(path), flags, 0o644)
        try:
            if fcntl is not None:
                fcntl.flock(fd, fcntl.LOCK_EX)
            try:
                st = os.fstat(fd)
                prefix = b''
                if st.st_size > 0:
                    last_byte = os.pread(fd, 1, st.st_size - 1)
                    if last_byte != b'\n':
                        prefix = b'\n'
                data = prefix + line
                view = memoryview(data)
                written = 0
                while written < len(data):
                    n = os.write(fd, view[written:])
                    if n <= 0:
                        raise OSError(f'short write appending JSONL record to {path}')
                    written += n
            finally:
                if fcntl is not None:
                    fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)


class InklingSteeringBank:
    """Thread-safe serving loader & retriever for Inkling KB steering vectors and codebooks.

    Loads trained artifacts from:
      - ``kb-steering-bank.jsonl`` / ``steering_bank.jsonl`` / ``inkling_steering_bank.jsonl`` (written by ``bank_steering_vectors``)
      - ``codebook-step-*.pt`` checkpoints (written by ``train_inkling_kb_encoder.py``)
      - or a directory containing either/both (auto-selecting latest ``codebook-step-*.pt``).

    Returns exact variational slot 5-tuples ``(z, k, w, valid, log_sigma)`` consumable directly by
    ``PerCallNeuralHKBCompiler`` alongside ``seed_kb`` and ``scoped_kb``, with fail-closed
    ``exclude_tasks`` filtering and live retrieval telemetry.
    """

    def __init__(
        self,
        *,
        source_path: Path,
        key_dim: int,
        value_dim: int,
        entries: list[dict],
        codebook_weight: torch.Tensor | None = None,
        codebook_key_weight: torch.Tensor | None = None,
    ) -> None:
        self.source_path = Path(source_path).resolve()
        self.key_dim = int(key_dim)
        self.value_dim = int(value_dim)
        self._entries = entries
        self._codebook_weight = codebook_weight
        self._codebook_key_weight = codebook_key_weight
        self._lock = threading.Lock()
        self._queries = 0
        self._hits = 0
        self._slots_injected = 0

    @classmethod
    def from_path(
        cls,
        path: str | Path,
        *,
        key_dim: int = 128,
        value_dim: int = 256,
        min_ablation_gain: float = 0.0,
    ) -> 'InklingSteeringBank':
        resolved = Path(path).resolve(strict=True)
        jsonl_files: list[Path] = []
        codebook_file: Path | None = None
        if resolved.is_dir():
            for name in ('kb-steering-bank.jsonl', 'steering_bank.jsonl', 'inkling_steering_bank.jsonl'):
                cand = resolved / name
                if cand.is_file():
                    jsonl_files.append(cand)
            cb_cands = sorted(resolved.glob('codebook-step-*.pt'))
            if cb_cands:
                codebook_file = cb_cands[-1]
        elif resolved.suffix == '.jsonl':
            jsonl_files.append(resolved)
        elif resolved.suffix == '.pt':
            codebook_file = resolved
        else:
            raise ValueError(f'Unsupported Inkling steering artifact path: {resolved}')

        entries: list[dict] = []
        for jf in jsonl_files:
            with jf.open('r', encoding='utf-8') as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    if not isinstance(rec, dict) or 'z_slots' not in rec:
                        continue
                    gain = float(rec.get('ablation_gain', 0.0) or 0.0)
                    if gain < float(min_ablation_gain):
                        continue
                    z_raw = torch.as_tensor(rec['z_slots'], dtype=torch.float32)
                    if z_raw.ndim == 1:
                        z_raw = z_raw.unsqueeze(0)
                    if z_raw.ndim != 2 or int(z_raw.shape[-1]) != int(value_dim) or not torch.isfinite(z_raw).all():
                        continue
                    k_tensor: torch.Tensor | None = None
                    if rec.get('key') is not None:
                        kt = torch.as_tensor(rec['key'], dtype=torch.float32).reshape(-1)
                        if int(kt.shape[0]) == int(key_dim) and torch.isfinite(kt).all() and float(kt.norm().item()) > 1e-6:
                            k_tensor = torch.nn.functional.normalize(kt, dim=-1)
                    entries.append({
                        'task_id': str(rec.get('task_id') or '').strip() or None,
                        'scope': str(rec.get('scope') or 'agentic'),
                        'ablation_gain': gain,
                        'z_slots': z_raw.contiguous(),
                        'key': k_tensor,
                        'text': str(rec.get('text') or ''),
                    })
        entries.sort(key=lambda item: float(item['ablation_gain']), reverse=True)

        cb_weight: torch.Tensor | None = None
        cb_key_weight: torch.Tensor | None = None
        if codebook_file is not None and codebook_file.is_file():
            payload = torch.load(codebook_file, map_location='cpu', weights_only=False)
            cb_sd = payload.get('codebook') if isinstance(payload, dict) else None
            if isinstance(cb_sd, dict) and 'weight' in cb_sd:
                w = torch.as_tensor(cb_sd['weight'], dtype=torch.float32)
                if w.ndim == 2 and int(w.shape[-1]) == int(value_dim) and torch.isfinite(w).all():
                    cb_weight = w.contiguous()
                if 'key_weight' in cb_sd and cb_sd['key_weight'] is not None:
                    kw = torch.as_tensor(cb_sd['key_weight'], dtype=torch.float32)
                    if (
                        kw.ndim == 2
                        and cb_weight is not None
                        and int(kw.shape[0]) == int(cb_weight.shape[0])
                        and int(kw.shape[-1]) == int(key_dim)
                        and torch.isfinite(kw).all()
                    ):
                        cb_key_weight = torch.nn.functional.normalize(kw, dim=-1).contiguous()

        if not entries and cb_weight is None:
            raise ValueError(
                f'Inkling steering path {resolved} yielded zero compatible steering entries or codebook vectors '
                f'(expected key_dim={key_dim}, value_dim={value_dim})'
            )
        return cls(
            source_path=resolved,
            key_dim=key_dim,
            value_dim=value_dim,
            entries=entries,
            codebook_weight=cb_weight,
            codebook_key_weight=cb_key_weight,
        )

    def retrieve_variational_slots(
        self,
        q_vec: torch.Tensor | None,
        *,
        exclude_tasks: tuple[str, ...] = (),
        max_slots: int = 4,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        """Retrieve up to ``max_slots`` Inkling steering vectors as ``(z, k, w, valid, log_sigma)``."""
        cap = max(1, int(max_slots))
        excluded = {str(t).strip() for t in exclude_tasks if t}
        q_norm: torch.Tensor | None = None
        if q_vec is not None:
            qt = torch.as_tensor(q_vec, dtype=torch.float32).reshape(-1)
            if int(qt.shape[0]) == self.key_dim and torch.isfinite(qt).all() and float(qt.norm().item()) > 1e-6:
                q_norm = torch.nn.functional.normalize(qt, dim=-1)

        chosen_z: list[torch.Tensor] = []
        chosen_k: list[torch.Tensor] = []
        chosen_w: list[float] = []

        scored_entries: list[tuple[float, dict]] = []
        for ent in self._entries:
            if ent['task_id'] and ent['task_id'] in excluded:
                continue
            sim = 0.0
            if q_norm is not None and ent['key'] is not None:
                sim = float(torch.dot(q_norm, ent['key']).item())
            score = sim + 0.05 * max(0.0, float(ent['ablation_gain']))
            scored_entries.append((score, ent))
        scored_entries.sort(key=lambda pair: pair[0], reverse=True)

        for score, ent in scored_entries:
            if len(chosen_z) >= cap:
                break
            z_mat = ent['z_slots']
            ent_k = ent['key'] if ent['key'] is not None else torch.zeros(self.key_dim, dtype=torch.float32)
            weight_val = max(0.1, min(1.0, 0.5 + 0.5 * score))
            for slot_row in z_mat:
                if len(chosen_z) >= cap:
                    break
                chosen_z.append(slot_row)
                chosen_k.append(ent_k)
                chosen_w.append(weight_val)

        # Fall back / supplement from trained codebook atoms when bank entries didn't fill `cap`.
        if len(chosen_z) < cap and self._codebook_weight is not None:
            need = cap - len(chosen_z)
            if q_norm is not None and self._codebook_key_weight is not None:
                sims = self._codebook_key_weight @ q_norm
                top_k = min(need, int(sims.shape[0]))
                vals, idxs = torch.topk(sims, k=top_k)
                for s_val, idx in zip(vals.tolist(), idxs.tolist()):
                    chosen_z.append(self._codebook_weight[int(idx)])
                    chosen_k.append(self._codebook_key_weight[int(idx)])
                    chosen_w.append(max(0.1, min(1.0, 0.5 + 0.5 * float(s_val))))
            else:
                top_k = min(need, int(self._codebook_weight.shape[0]))
                for idx in range(top_k):
                    chosen_z.append(self._codebook_weight[idx])
                    chosen_k.append(torch.zeros(self.key_dim, dtype=torch.float32))
                    chosen_w.append(0.5)

        with self._lock:
            self._queries += 1
            if chosen_z:
                self._hits += 1
                self._slots_injected += len(chosen_z)

        if not chosen_z:
            return (
                torch.zeros((1, 1, self.value_dim), dtype=torch.float32),
                torch.zeros((1, 1, self.key_dim), dtype=torch.float32),
                torch.zeros((1, 1), dtype=torch.float32),
                torch.zeros((1, 1), dtype=torch.bool),
                torch.full((1, 1, self.value_dim), -1.4, dtype=torch.float32),
            )

        z_t = torch.stack(chosen_z, dim=0).unsqueeze(0)
        k_t = torch.stack(chosen_k, dim=0).unsqueeze(0)
        w_t = torch.tensor(chosen_w, dtype=torch.float32).unsqueeze(0)
        v_t = torch.ones((1, len(chosen_z)), dtype=torch.bool)
        ls_t = torch.full((1, len(chosen_z), self.value_dim), -1.4, dtype=torch.float32)
        return z_t, k_t, w_t, v_t, ls_t

    def health_payload(self) -> dict:
        with self._lock:
            queries = int(self._queries)
            hits = int(self._hits)
            slots = int(self._slots_injected)
        return {
            'active': True,
            'source_path': str(self.source_path),
            'bank_entries': len(self._entries),
            'codebook_size': int(self._codebook_weight.shape[0]) if self._codebook_weight is not None else 0,
            'has_codebook_keys': self._codebook_key_weight is not None,
            'key_dim': self.key_dim,
            'value_dim': self.value_dim,
            'queries': queries,
            'hits': hits,
            'slots_injected': slots,
        }


class _CompositeSeedKB:
    """Combines an optional SQLite ``SeedKnowledgeBase`` with an in-memory ``InklingSteeringBank``."""

    def __init__(self, base_seed_kb, steering_bank: InklingSteeringBank) -> None:
        self.base_seed_kb = base_seed_kb
        self.steering_bank = steering_bank
        self.path = str(base_seed_kb.path) if base_seed_kb is not None else str(steering_bank.source_path)
        self.scopes = tuple(getattr(base_seed_kb, 'scopes', ())) + ('inkling:steering',)
        self.key_dim = steering_bank.key_dim
        self.value_dim = steering_bank.value_dim
        self.kb = getattr(base_seed_kb, 'kb', None)

    def retrieve_variational_slots(
        self,
        q_vec: torch.Tensor,
        *,
        exclude_tasks: tuple[str, ...] = (),
        max_slots: int = 8,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        steer_cap = max(1, min(4, int(max_slots) // 2 if self.base_seed_kb is not None else int(max_slots)))
        st_z, st_k, st_w, st_v, st_ls = self.steering_bank.retrieve_variational_slots(
            q_vec, exclude_tasks=exclude_tasks, max_slots=steer_cap,
        )
        if self.base_seed_kb is None:
            return st_z, st_k, st_w, st_v, st_ls
        base_cap = max(1, int(max_slots) - int(st_v.sum().item()))
        bz, bk, bw, bv, bls = self.base_seed_kb.retrieve_variational_slots(
            q_vec, exclude_tasks=exclude_tasks, max_slots=base_cap,
        )
        if not bool(st_v.any()):
            return bz, bk, bw, bv, bls
        if not bool(bv.any()):
            return st_z, st_k, st_w, st_v, st_ls
        return (
            torch.cat([bz, st_z], dim=1),
            torch.cat([bk, st_k], dim=1),
            torch.cat([bw, st_w], dim=1),
            torch.cat([bv, st_v], dim=1),
            torch.cat([bls, st_ls], dim=1),
        )

    def close(self) -> None:
        if self.base_seed_kb is not None and hasattr(self.base_seed_kb, 'close'):
            self.base_seed_kb.close()


class CompiledSiteService:
    """Thread-safe Mode-P compiled-site service backed by `PerCallNeuralHKBCompiler`."""

    def __init__(
        self,
        compiler: PerCallNeuralHKBCompiler,
        *,
        compiler_sha: str,
        policy_sha: str,
        support_store_path: str | Path | None = None,
        allow_kb_writes: bool | None = None,
        kb_rollout_log: str | Path | None = None,
        inkling_steering: InklingSteeringBank | None = None,
    ):
        self.compiler = compiler
        self.compiler_sha = str(compiler_sha)
        self.policy_sha = str(policy_sha)
        self.inkling_steering = inkling_steering
        self._support_store_path = Path(support_store_path) if support_store_path is not None else None
        self._kb_rollout_log = Path(kb_rollout_log) if kb_rollout_log is not None else None
        self._pending_kb_rollouts: OrderedDict[str, dict] = OrderedDict()
        self._latest_rollout_by_site: dict[str, str] = {}
        self._kb_rollouts_logged = 0
        self._allow_kb_writes = (
            bool(allow_kb_writes)
            if allow_kb_writes is not None
            else _env_bool('NATLANG_T3_SUPPORT_WRITE', True)
        )
        self._lock = threading.Lock()
        self._kb_owner_tid = threading.get_ident()
        self._worker_lock = threading.Lock()
        self._worker_queue: queue.Queue | None = None
        self._worker_thread: threading.Thread | None = None
        self._kb_reload_count = 0
        self._kb_reload_seq = 0
        self._owner_kb_stamp = (
            _sqlite_file_stamp(Path(compiler.scoped_kb.kb.path))
            if compiler.scoped_kb is not None else None
        )
        self._owner_kb_data_version = (
            _sqlite_data_version(compiler.scoped_kb)
            if compiler.scoped_kb is not None else None
        )
        self._last_kb_generation = None
        if compiler.scoped_kb is not None and hasattr(compiler.scoped_kb, 'provenance'):
            try:
                self._last_kb_generation = compiler.scoped_kb.provenance().get('generation')
            except Exception:
                self._last_kb_generation = None

    def _reopen_scoped_kb(self, kb):
        from .hkb_bridge import ScopedExperienceKB
        path = Path(kb.kb.path)
        admission = kb.admission
        key_dim = kb.key_dim
        value_dim = kb.value_dim
        index_kind = kb.kb.index_kind
        readonly = bool(getattr(kb, '_readonly', True))
        immutable = bool(getattr(kb.kb, 'immutable', False))
        kb.close()
        return ScopedExperienceKB(
            path, admission=admission, key_dim=key_dim, value_dim=value_dim,
            index=index_kind, readonly=readonly, immutable=immutable,
        )

    def _maybe_reload_owner_kb_locked(self, *, force: bool = False) -> bool:
        kb = self.compiler.scoped_kb
        if kb is None:
            return False
        if not force and getattr(kb.kb, 'immutable', False):
            return False
        path = Path(kb.kb.path)
        cur_stamp = _sqlite_file_stamp(path)
        cur_dv = _sqlite_data_version(kb)
        if not force and cur_stamp == self._owner_kb_stamp and cur_dv == self._owner_kb_data_version:
            return False
        new_kb = self._reopen_scoped_kb(kb)
        self.compiler.scoped_kb = new_kb
        self.compiler._cache.clear()
        self._owner_kb_stamp = _sqlite_file_stamp(path)
        self._owner_kb_data_version = _sqlite_data_version(new_kb)
        try:
            self._last_kb_generation = new_kb.provenance().get('generation')
        except Exception:
            pass
        self._kb_reload_count += 1
        return True

    def _ensure_kb_worker(self) -> queue.Queue:
        """Dedicated single worker thread owning its own readonly ``ScopedExperienceKB`` and/or
        ``SeedKnowledgeBase`` SQLite connections so multi-threaded HTTP servers (`ThreadingHTTPServer` /
        `serve/http.py`) never violate SQLite's thread affinity while keeping the KB in-RAM index warm
        and automatically reloading whenever ``train_kb_only_rl.py`` updates the SQLite file on disk.

        Synchronizes startup BEFORE registering the queue so any SQLite open error fails immediately
        instead of hanging callers on an unserviced queue."""
        with self._worker_lock:
            if self._worker_queue is not None and self._worker_thread is not None and self._worker_thread.is_alive():
                return self._worker_queue
            self._worker_queue = None
            self._worker_thread = None
            kb = self.compiler.scoped_kb
            kb_spec = (
                (kb.kb.path, kb.admission, kb.key_dim, kb.value_dim, kb.kb.index_kind, bool(getattr(kb.kb, 'immutable', False)))
                if kb is not None else None
            )
            skb = self.compiler.seed_kb
            base_skb = skb.base_seed_kb if isinstance(skb, _CompositeSeedKB) else skb
            steering_bank = skb.steering_bank if isinstance(skb, _CompositeSeedKB) else self.inkling_steering
            seed_spec = (
                (base_skb.path, base_skb.scopes, base_skb.key_dim, base_skb.value_dim, base_skb.kb.index_kind, bool(getattr(base_skb.kb, 'immutable', False)))
                if base_skb is not None else None
            )
            q: queue.Queue = queue.Queue()
            startup_evt = threading.Event()
            startup_err: list[BaseException] = []

            def loop():
                from .hkb_bridge import ScopedExperienceKB, SeedKnowledgeBase
                thread_kb = None
                thread_seed_kb = None
                worker_stamp = None
                worker_dv = None
                worker_seq = self._kb_reload_seq
                try:
                    if kb_spec is not None:
                        path, admission, key_dim, value_dim, index_kind, immutable = kb_spec
                        thread_kb = ScopedExperienceKB(
                            path, admission=admission, key_dim=key_dim, value_dim=value_dim,
                            index=index_kind, readonly=True, immutable=immutable,
                        )
                        worker_stamp = _sqlite_file_stamp(Path(path))
                        worker_dv = _sqlite_data_version(thread_kb)
                    if seed_spec is not None:
                        s_path, s_scopes, s_kd, s_vd, s_idx, s_immutable = seed_spec
                        raw_thread_seed = SeedKnowledgeBase(
                            s_path, scopes=s_scopes, key_dim=s_kd, value_dim=s_vd, index=s_idx, immutable=s_immutable,
                        )
                        thread_seed_kb = (
                            _CompositeSeedKB(raw_thread_seed, steering_bank)
                            if steering_bank is not None else raw_thread_seed
                        )
                    elif steering_bank is not None:
                        thread_seed_kb = _CompositeSeedKB(None, steering_bank)
                except BaseException as exc:
                    if thread_kb is not None:
                        try:
                            thread_kb.close()
                        except Exception:
                            pass
                    if thread_seed_kb is not None:
                        try:
                            thread_seed_kb.close()
                        except Exception:
                            pass
                    startup_err.append(exc)
                    startup_evt.set()
                    return
                startup_evt.set()
                try:
                    while True:
                        item = q.get()
                        if item is None:
                            return
                        kind = item[0]
                        if kind == 'reload':
                            fut = item[1]
                            try:
                                reloaded = False
                                kb_gen = None
                                with self._lock:
                                    if thread_kb is not None and kb_spec is not None:
                                        thread_kb.close()
                                        path, admission, key_dim, value_dim, index_kind, immutable = kb_spec
                                        thread_kb = ScopedExperienceKB(
                                            path, admission=admission, key_dim=key_dim, value_dim=value_dim,
                                            index=index_kind, readonly=True, immutable=immutable,
                                        )
                                        worker_stamp = _sqlite_file_stamp(Path(path))
                                        worker_dv = _sqlite_data_version(thread_kb)
                                        worker_seq = self._kb_reload_seq
                                        self.compiler._cache.clear()
                                        self._kb_reload_count += 1
                                        try:
                                            self._last_kb_generation = thread_kb.provenance().get('generation')
                                        except Exception:
                                            pass
                                        reloaded = True
                                        kb_gen = thread_kb.provenance().get('generation')
                                        self._last_kb_generation = kb_gen
                                fut.set_result({
                                    'ok': True,
                                    'reloaded': reloaded,
                                    'reloadCount': self._kb_reload_count,
                                    'kbGeneration': kb_gen,
                                })
                            except BaseException as exc:
                                fut.set_exception(exc)
                            continue
                        if kind == 'query_support':
                            _, query_args, fut = item
                            try:
                                with self._lock:
                                    if thread_kb is not None and kb_spec is not None:
                                        path, admission, key_dim, value_dim, index_kind, immutable = kb_spec
                                        needs_reload = self._kb_reload_seq != worker_seq
                                        if not immutable and not needs_reload:
                                            cur_stamp = _sqlite_file_stamp(Path(path))
                                            cur_dv = _sqlite_data_version(thread_kb)
                                            needs_reload = cur_stamp != worker_stamp or cur_dv != worker_dv
                                        if needs_reload:
                                            thread_kb.close()
                                            thread_kb = ScopedExperienceKB(
                                                path, admission=admission, key_dim=key_dim, value_dim=value_dim,
                                                index=index_kind, readonly=True, immutable=immutable,
                                            )
                                            worker_stamp = _sqlite_file_stamp(Path(path))
                                            worker_dv = _sqlite_data_version(thread_kb)
                                            worker_seq = self._kb_reload_seq
                                            self.compiler._cache.clear()
                                            self._kb_reload_count += 1
                                            try:
                                                self._last_kb_generation = thread_kb.provenance().get('generation')
                                            except Exception:
                                                pass
                                    res = self._query_support_locked(thread_kb, **query_args)
                                fut.set_result(res)
                            except BaseException as exc:
                                fut.set_exception(exc)
                            continue
                        _, req, owner, fut = item
                        try:
                            with self._lock:
                                if thread_kb is not None and kb_spec is not None:
                                    path, admission, key_dim, value_dim, index_kind, immutable = kb_spec
                                    needs_reload = self._kb_reload_seq != worker_seq
                                    if not immutable and not needs_reload:
                                        cur_stamp = _sqlite_file_stamp(Path(path))
                                        cur_dv = _sqlite_data_version(thread_kb)
                                        needs_reload = cur_stamp != worker_stamp or cur_dv != worker_dv
                                    if needs_reload:
                                        thread_kb.close()
                                        thread_kb = ScopedExperienceKB(
                                            path, admission=admission, key_dim=key_dim, value_dim=value_dim,
                                            index=index_kind, readonly=True, immutable=immutable,
                                        )
                                        worker_stamp = _sqlite_file_stamp(Path(path))
                                        worker_dv = _sqlite_data_version(thread_kb)
                                        worker_seq = self._kb_reload_seq
                                        self.compiler._cache.clear()
                                        self._kb_reload_count += 1
                                        try:
                                            self._last_kb_generation = thread_kb.provenance().get('generation')
                                        except Exception:
                                            pass
                                orig_kb = self.compiler.scoped_kb
                                orig_seed_kb = self.compiler.seed_kb
                                if thread_kb is not None:
                                    self.compiler.scoped_kb = thread_kb
                                if thread_seed_kb is not None:
                                    self.compiler.seed_kb = thread_seed_kb
                                try:
                                    res = self.compiler.compile_call(req, owner=owner)
                                finally:
                                    self.compiler.scoped_kb = orig_kb
                                    self.compiler.seed_kb = orig_seed_kb
                            fut.set_result(res)
                        except BaseException as exc:
                            fut.set_exception(exc)
                finally:
                    with self._worker_lock:
                        if self._worker_queue is q:
                            self._worker_queue = None
                            self._worker_thread = None
                    # Drain any remaining queued requests so no caller can hang on an exited worker.
                    while True:
                        try:
                            leftover = q.get_nowait()
                        except queue.Empty:
                            break
                        if leftover is None:
                            continue
                        lfut = leftover[-1]
                        if isinstance(lfut, Future) and not lfut.done():
                            lfut.set_exception(RuntimeError('T3 KB worker thread exited before completing request'))
                    if thread_kb is not None:
                        thread_kb.close()
                    if thread_seed_kb is not None:
                        thread_seed_kb.close()

            thread = threading.Thread(target=loop, name='t3-compile-kb-worker', daemon=True)
            thread.start()
            if not startup_evt.wait(timeout=30.0):
                raise RuntimeError('T3 KB worker startup timed out after 30s')
            if startup_err:
                raise RuntimeError(f'T3 KB worker startup failed: {startup_err[0]}') from startup_err[0]
            if not thread.is_alive():
                raise RuntimeError('T3 KB worker exited immediately after startup')
            self._worker_queue = q
            self._worker_thread = thread
            return q

    def reload_kb(self) -> dict:
        """Explicitly reload the ``ScopedExperienceKB`` SQLite index from disk and clear compile cache."""
        if self.compiler.scoped_kb is None:
            return {'ok': True, 'reloaded': False, 'reloadCount': self._kb_reload_count, 'kbGeneration': None}
        self._kb_reload_seq += 1
        with self._worker_lock:
            q = self._worker_queue
        if q is not None:
            fut: Future = Future()
            q.put(('reload', fut))
            res = fut.result()
            if threading.get_ident() == self._kb_owner_tid:
                with self._lock:
                    self._maybe_reload_owner_kb_locked(force=True)
            return res
        if threading.get_ident() != self._kb_owner_tid:
            fut_w: Future = Future()
            self._ensure_kb_worker().put(('reload', fut_w))
            return fut_w.result()
        with self._lock:
            reloaded = self._maybe_reload_owner_kb_locked(force=True)
            kb_gen = self.compiler.scoped_kb.provenance().get('generation') if self.compiler.scoped_kb is not None else None
            return {
                'ok': True,
                'reloaded': reloaded,
                'reloadCount': self._kb_reload_count,
                'kbGeneration': kb_gen,
            }

    def close(self) -> None:
        with self._worker_lock:
            q, thread = self._worker_queue, self._worker_thread
            self._worker_queue = None
            self._worker_thread = None
        if q is not None:
            q.put(None)
        if thread is not None:
            thread.join(timeout=5.0)

    @classmethod
    def from_t2_state(
        cls,
        *,
        state_path: str | Path,
        checkpoint: str | Path | None = None,
        base: str | Path | None = None,
        release_root: str | Path,
        actor_store_dir: str | Path | None = None,
        engine=None,
        store=None,
        policy_sha: str | None = None,
        device: str = 'cuda',
        dtype: str | None = 'bfloat16',
        writer=None,
        load_experience_writer: bool = True,
        writer_snapshot: str | Path | None = None,
        immutable_basis: bool = False,
        scoped_kb=None,
        seed_kb=None,
        native_query_projector=None,
        max_cache_entries: int = 256,
        max_header_cache_entries: int = 128,
        cleanup_evicted_releases: bool = True,
        support_store_path: str | Path | None = None,
        allow_kb_writes: bool | None = None,
        kb_rollout_log: str | Path | None = None,
        inkling_steering: InklingSteeringBank | str | Path | None = None,
    ) -> 'CompiledSiteService':
        """Load a Mode-P T3 service from a T2 ``learner-state.pt`` or ``best-compiler-state.pt``.

        When ``engine`` is supplied (e.g. co-hosted with ``--engine native``), reuses that loaded engine directly
        without duplicating weights; when ``store`` is supplied, shares that ``TensorStore`` so compiled ``.nzs`` +
        ``.nnt`` artifacts are immediately visible to the serving actor.
        """
        from ..serve import load_native_engine
        from ..serve.store import TensorStore
        state_path = Path(state_path)
        release_root = Path(release_root)
        release_root.mkdir(parents=True, exist_ok=True)
        saved = torch.load(state_path, map_location='cpu', weights_only=False)
        config = CompiledSiteConfig.from_dict(saved['config'])
        if engine is None:
            if checkpoint is None:
                raise ValueError('from_t2_state requires either engine or checkpoint')
            engine = load_native_engine(
                str(checkpoint), base=str(base) if base is not None else None, device=device,
                dtype=getattr(torch, dtype) if dtype else None, training_state=False,
            )
            target_device = device
        else:
            target_device = (
                device if device else (getattr(engine, 'device', None)
                                       or str(next(engine.shared_model.parameters()).device))
            )
        # Share the serving actor's TensorStore when co-hosted so compiled .nzs + .nnt + basis artifacts are visible immediately.
        if store is not None:
            engine.store = store
        elif actor_store_dir is not None:
            engine.store = TensorStore(Path(actor_store_dir))
        elif getattr(engine, 'store', None) is None:
            engine.store = TensorStore(release_root / 'store')

        basis_module = None
        has_learned_basis = saved.get('basis') is not None and bool(saved.get('learn_basis', True))
        if has_learned_basis:
            basis_module = create_learned_compiler_basis(engine, config.targets, config.rank)
            basis_module.load_state_dict(saved['basis'])
            basis_id, adapter_id = basis_module.save_artifact(engine)
            basis_module.basis_id, basis_module.adapter_id = basis_id, adapter_id
            # Serving cores are predicted by the head; the frozen basis is already
            # published and exported to SGLang. No second GPU basis allocation.
            basis_module = basis_module.to('cpu' if immutable_basis else target_device)
        else:
            adapter_id = create_compiler_adapter(engine, config.targets, config.rank)
        head = CompiledSiteHead(config).to(target_device)
        head.load_state_dict(saved['head'])
        head.eval()
        # Reconstruct experience writer automatically from T2 checkpoint when not passed explicitly
        # (fixes live support_traces conditioning on serve_native_checkpoint.py & standalone T3 servers).
        if load_experience_writer and writer is None and saved.get('writer') is not None:
            w_backend = str(saved.get('writer_backend') or 'embed')
            if w_backend == 'embed':
                from .live_kb_writer import LiveExperienceWriter, _engine_embedding_weight
                emb_dim = int(_engine_embedding_weight(engine).shape[-1])
                w_sd = saved['writer']
                w_hidden = int(w_sd['in_proj.weight'].shape[0]) if 'in_proj.weight' in w_sd else 256
                writer = LiveExperienceWriter(
                    emb_dim,
                    value_dim=config.value_dim,
                    key_dim=config.key_dim,
                    num_heads=config.num_heads,
                    hidden_dim=w_hidden,
                    variational=bool(getattr(config, 'variational_kb', False)),
                ).to(target_device)
                writer.load_state_dict(w_sd, strict=False)
                writer.eval()
            elif w_backend == 'pplx':
                pplx_rev = saved.get('pplx_revision')
                if pplx_rev:
                    if writer_snapshot is not None:
                        # Keep Hindsight's canonical HF repo ID: its dense
                        # projection is loaded with hf_hub_download, not AutoModel.
                        snapshot = Path(writer_snapshot) / str(pplx_rev)
                        if not snapshot.is_dir():
                            raise ValueError('published PPLX writer snapshot differs from compiler revision')
                    from .live_kb_writer import PplxWarmstartWriter
                    writer = PplxWarmstartWriter.from_warmstart(
                        revision=str(pplx_rev),
                        warmstart_dir=None,
                        device=target_device,
                        value_dim=config.value_dim,
                        key_dim=config.key_dim,
                        num_heads=config.num_heads,
                        variational=bool(getattr(config, 'variational_kb', False)),
                    ).to(target_device)
                    writer.load_state_dict(saved['writer'], strict=False)
                    writer.eval()
        resolved_policy_sha = (
            str(policy_sha) if policy_sha
            else (getattr(engine, 'checkpoint_sha256', None)
                  or (sha256_file_hex(checkpoint) if checkpoint is not None else ''))
        )
        if not resolved_policy_sha:
            raise ValueError('from_t2_state could not determine policy_sha; pass policy_sha or checkpoint')
        steering_bank: InklingSteeringBank | None = None
        if isinstance(inkling_steering, InklingSteeringBank):
            steering_bank = inkling_steering
        elif inkling_steering is not None:
            steering_bank = InklingSteeringBank.from_path(
                inkling_steering,
                key_dim=config.key_dim,
                value_dim=config.value_dim,
            )
        effective_seed_kb = _CompositeSeedKB(seed_kb, steering_bank) if steering_bank is not None else seed_kb
        compiler = PerCallNeuralHKBCompiler(
            engine, head, adapter_id=adapter_id, release_root=release_root,
            writer=writer, scoped_kb=scoped_kb, seed_kb=effective_seed_kb, basis_module=basis_module,
            native_query_projector=native_query_projector,
            immutable_basis=immutable_basis,
            max_cache_entries=int(max_cache_entries),
            max_header_cache_entries=int(max_header_cache_entries),
            cleanup_evicted_releases=bool(cleanup_evicted_releases),
        )
        return cls(
            compiler,
            compiler_sha=sha256_file_hex(state_path),
            policy_sha=resolved_policy_sha,
            support_store_path=support_store_path,
            allow_kb_writes=allow_kb_writes,
            kb_rollout_log=kb_rollout_log,
            inkling_steering=steering_bank,
        )

    def health_payload(self) -> dict:
        cache_stats_fn = getattr(self.compiler, 'cache_stats', None)
        cache_stats = cache_stats_fn() if callable(cache_stats_fn) else None
        can_record_kb = bool(
            self._allow_kb_writes
            and self.compiler.scoped_kb is not None
            and getattr(self.compiler, 'writer', None) is not None
        )
        return {
            'ok': True,
            'mode': 'mode-p',
            'compilerSha': self.compiler_sha,
            'policySha': self.policy_sha,
            'hasBasis': getattr(self.compiler, 'basis_module', None) is not None,
            'hasWriter': getattr(self.compiler, 'writer', None) is not None,
            'hasQueryProjector': getattr(self.compiler, 'native_query_projector', None) is not None,
            'hasKb': (self.compiler.scoped_kb is not None or self.compiler.seed_kb is not None),
            'hasScopedKb': self.compiler.scoped_kb is not None,
            'hasSeedKb': self.compiler.seed_kb is not None,
            'supportsRecordSupport': bool(can_record_kb or self._support_store_path is not None),
            'kbGeneration': self._last_kb_generation,
            'variationalKb': bool(getattr(self.compiler.head.config, 'variational_kb', False)),
            'kbReloadCount': int(self._kb_reload_count),
            'kbRolloutLog': str(self._kb_rollout_log) if self._kb_rollout_log is not None else None,
            'kbRolloutsLogged': int(self._kb_rollouts_logged),
            'inklingSteering': self.inkling_steering.health_payload() if self.inkling_steering is not None else None,
            'cacheStats': cache_stats,
        }

    def export_sglang_shared_basis(
        self,
        path: str | Path,
        *,
        adapter_targets: dict[str, dict] | None = None,
        module_rows: dict[str, int] | None = None,
    ) -> dict:
        """Export this compiler's shared ``(U, V)`` basis as FP32 safetensors for ``sglang-natlang``'s
        ``NATLANG_SHARED_BASIS_BCA`` slots."""
        if self.compiler.basis_module is not None:
            return self.compiler.basis_module.export_sglang_shared_basis(
                path, adapter_targets=adapter_targets, module_rows=module_rows,
            )
        from ..serve.shared_basis_bca import export_sglang_shared_basis
        adapter_rec = self.compiler.engine.store.get_native_tensor_artifact(self.compiler.adapter_id)
        if adapter_rec is None or not adapter_rec.artifact.source_artifact_id:
            raise ValueError('compiler adapter has no stored basis artifact to export')
        basis_rec = self.compiler.engine.store.get_native_tensor_artifact(adapter_rec.artifact.source_artifact_id)
        if basis_rec is None:
            raise ValueError(f'missing stored basis artifact {adapter_rec.artifact.source_artifact_id}')
        basis_spec = (basis_rec.artifact.provenance or {}).get('adapter_spec') or {}
        names = list(basis_spec.get('parameter_names') or ())
        left = {n: basis_rec.artifact.tensors['left.' + n] for n in names}
        right = {n: basis_rec.artifact.tensors['right.' + n] for n in names}
        return export_sglang_shared_basis(
            left, right, path,
            adapter_targets=adapter_targets, module_rows=module_rows,
            basis_id=basis_rec.id,
        )

    def compile_site(
        self,
        *,
        site_id: str,
        header: str,
        messages: list[dict] | None = None,
        tools: list[dict] | None = None,
        partial_args_json: str | None = None,
        scopes: tuple[str, ...] = ('natlang:global',),
        exclude_tasks: tuple[str, ...] = (),
        scope_headers: tuple[str, ...] = (),
        support_traces: tuple[str, ...] = (),
        query_text: str | None = None,
        max_kb_slots: int = 8,
        sample_variational: bool = False,
        sample_retrieval: bool = False,
        retrieval_temperature: float = 0.25,
        sample_seed: int | None = None,
        owner: str | None = None,
        task_id: str | None = None,
        group: str | None = None,
        rollout_id: str | None = None,
    ) -> dict:
        effective_header = (
            f'{header}\n\nBound arguments: {partial_args_json}'
            if partial_args_json and partial_args_json not in header else header
        )
        msgs = list(messages) if messages else [
            {'role': 'system', 'content': 'You are executing a Natlang function call.'},
            {'role': 'user', 'content': effective_header},
        ]
        req = PerCallCompileRequest(
            site_id=site_id,
            header=effective_header,
            messages=msgs,
            tools=list(tools or ()),
            compiler_sha=self.compiler_sha,
            policy_sha=self.policy_sha,
            scopes=tuple(scopes),
            exclude_tasks=tuple(exclude_tasks),
            scope_headers=tuple(scope_headers),
            support_traces=tuple(support_traces),
            query_text=query_text,
            max_kb_slots=int(max_kb_slots),
            sample_variational=bool(sample_variational),
            sample_retrieval=bool(sample_retrieval),
            retrieval_temperature=float(retrieval_temperature),
            sample_seed=sample_seed,
            capture_rollout_meta=bool(self._kb_rollout_log is not None),
        )
        needs_kb_worker = (
            (self.compiler.scoped_kb is not None)
            or (self.compiler.seed_kb is not None)
        )
        if needs_kb_worker and threading.get_ident() != self._kb_owner_tid:
            fut: Future = Future()
            self._ensure_kb_worker().put(('compile', req, owner, fut))
            compiled = fut.result()
        else:
            with self._lock:
                self._maybe_reload_owner_kb_locked()
                compiled = self.compiler.compile_call(req, owner=owner)
        artifacts = compiled.get('artifacts') or []
        adapter_id = artifacts[0]['artifact'] if artifacts else None
        soft = (compiled.get('softStates') or {}).get('soft:instructions') or {}
        native_state_id = soft.get('state')
        resp = {
            'adapterId': adapter_id,
            'nativeStateId': native_state_id,
            'cacheKey': compiled.get('cacheKey'),
            'kbHits': compiled.get('kbHits', 0),
            'kbGeneration': (compiled.get('provenance') or {}).get('kb_generation'),
            'kbReloadCount': int(self._kb_reload_count),
            'supportTracesUsed': compiled.get('supportTracesUsed', 0),
            'releaseDir': compiled.get('releaseDir'),
            'mode': 'mode-p',
        }
        vroll = compiled.get('variationalRollout')
        if vroll is not None:
            resp['variationalRollout'] = vroll
            if self._kb_rollout_log is not None and vroll.get('entries'):
                eff_rid = str(rollout_id or compiled.get('cacheKey') or site_id)
                pending = {
                    'rollout_id': eff_rid,
                    'cache_key': compiled.get('cacheKey'),
                    'site_id': site_id,
                    'task_id': str(task_id).strip() if task_id else None,
                    'group': str(group).strip() if group else None,
                    'scopes': list(scopes),
                    'variational_rollout': vroll,
                }
                with self._lock:
                    self._pending_kb_rollouts[eff_rid] = pending
                    self._pending_kb_rollouts.move_to_end(eff_rid)
                    self._latest_rollout_by_site[site_id] = eff_rid
                    while len(self._pending_kb_rollouts) > 2048:
                        self._pending_kb_rollouts.popitem(last=False)
                resp['rolloutId'] = eff_rid
        return resp

    def record_delayed_outcome(
        self,
        *,
        reward: float,
        cache_key: str | None = None,
        rollout_id: str | None = None,
        site_id: str | None = None,
        task_id: str | None = None,
        group: str | None = None,
        split: str = 'student_train',
        passed: bool | None = None,
        variational_rollout: dict | None = None,
    ) -> dict:
        """Record a delayed execution outcome reward for a KB-retrieved compile/decision episode
        into ``variational_rollouts.jsonl`` in the exact schema ``train_kb_only_rl.py`` consumes."""
        from .kb_overlay import training_split

        rew = float(reward)
        if not math.isfinite(rew):
            raise ValueError(f'reward must be finite, got {reward!r}')
        norm_split = training_split(split or 'student_train')

        pending: dict | None = None
        lookup_keys = [k for k in (rollout_id, cache_key) if k]
        with self._lock:
            for lk in lookup_keys:
                if lk in self._pending_kb_rollouts:
                    pending = self._pending_kb_rollouts.get(lk)
                    break
            if pending is None and site_id:
                latest_id = self._latest_rollout_by_site.get(str(site_id))
                if latest_id and latest_id in self._pending_kb_rollouts:
                    pending = self._pending_kb_rollouts.get(latest_id)

        vroll = variational_rollout if isinstance(variational_rollout, dict) else (
            pending.get('variational_rollout') if isinstance(pending, dict) else None
        )
        eff_site_id = str(site_id or (pending.get('site_id') if isinstance(pending, dict) else '') or '')
        eff_cache_key = str(cache_key or (pending.get('cache_key') if isinstance(pending, dict) else '') or '')
        eff_task_id = str(task_id or (pending.get('task_id') if isinstance(pending, dict) else '') or '').strip()
        eff_group = str(group or (pending.get('group') if isinstance(pending, dict) else '') or eff_task_id or eff_site_id or 'default').strip()

        kb = self.compiler.scoped_kb
        if kb is not None:
            excluded = kb.admission.excluded
            excluded_groups = getattr(kb.admission, 'excluded_source_groups', frozenset())
            for cand_id in (eff_task_id, eff_group):
                if cand_id and (cand_id in excluded or cand_id in excluded_groups):
                    raise ValueError(
                        f'refusing delayed outcome for held/excluded task or group {cand_id!r}'
                    )

        if self._kb_rollout_log is None:
            return {
                'ok': True,
                'logged': 0,
                'reason': 'kb_rollout_log_not_configured',
                'split': norm_split,
                'reward': rew,
            }

        entries = list((vroll or {}).get('entries') or ())
        if not entries:
            return {
                'ok': True,
                'logged': 0,
                'reason': 'no_pending_kb_rollout',
                'path': str(self._kb_rollout_log),
                'split': norm_split,
                'reward': rew,
            }

        now_iso = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
        top_entry_ids = [
            str(eid) for eid in ((vroll or {}).get('entry_ids') or [e.get('record_id') for e in entries])
            if eid
        ]
        top_cand_keys = (vroll or {}).get('candidate_keys')
        top_ret_indices = (vroll or {}).get('retrieved_indices')
        top_ret_lp = (vroll or {}).get('old_ret_log_p')
        top_ret_temp = float((vroll or {}).get('retrieval_temperature', 0.25))

        rows_to_write: list[dict] = []
        for idx, ent in enumerate(entries):
            if not isinstance(ent, dict) or not ent.get('record_id') or not ent.get('scope'):
                continue
            cand_keys = ent.get('candidate_keys') if ent.get('candidate_keys') is not None else top_cand_keys
            ret_indices = ent.get('retrieved_indices') if ent.get('retrieved_indices') is not None else top_ret_indices
            old_ret_lp = ent.get('old_ret_log_p') if ent.get('old_ret_log_p') is not None else top_ret_lp
            entry_cand_idx = ent.get('entry_candidate_idx')
            if entry_cand_idx is None and isinstance(ret_indices, list) and idx < len(ret_indices):
                entry_cand_idx = int(ret_indices[idx])
            row: dict = {
                'schema': 'natlang.kb-variational-rollout/1',
                'scope': str(ent['scope']),
                'split': norm_split,
                'record_id': str(ent['record_id']),
                'task_id': eff_task_id or eff_group,
                'group': eff_group,
                'reward': rew,
                'passed': bool(rew > 0.5) if passed is None else bool(passed),
                'sample_variational': bool(ent.get('sample_variational', False)),
                'z_sample': ent.get('z_sample'),
                'old_log_q': ent.get('old_log_q'),
                'query_key': ent.get('query_key') if ent.get('query_key') is not None else (vroll or {}).get('query_key'),
                'query_text': ent.get('query_text') or (vroll or {}).get('query_text') or '',
                'entry_ids': list(ent.get('entry_ids') or top_entry_ids),
                'site_id': eff_site_id,
                'cache_key': eff_cache_key,
                'timestamp': now_iso,
            }
            if ent.get('query_taps') is not None:
                row['query_taps'] = ent['query_taps']
            elif (vroll or {}).get('query_taps') is not None:
                row['query_taps'] = (vroll or {})['query_taps']
            if cand_keys is not None and ret_indices is not None and old_ret_lp is not None:
                row['candidate_keys'] = cand_keys
                row['retrieved_indices'] = [int(i) for i in ret_indices]
                if entry_cand_idx is not None:
                    row['entry_candidate_idx'] = int(entry_cand_idx)
                row['old_ret_log_p'] = float(old_ret_lp)
                row['retrieval_temperature'] = float(ent.get('retrieval_temperature', top_ret_temp))
            rows_to_write.append(row)

        with self._lock:
            for row in rows_to_write:
                _append_jsonl_atomic(self._kb_rollout_log, row)
            self._kb_rollouts_logged += len(rows_to_write)

        return {
            'ok': True,
            'logged': len(rows_to_write),
            'path': str(self._kb_rollout_log),
            'entryIds': top_entry_ids,
            'split': norm_split,
            'reward': rew,
            'taskId': eff_task_id or eff_group,
            'group': eff_group,
        }

    def record_verified_support(
        self,
        *,
        site_id: str,
        lesson_text: str | None = None,
        verified_result: str | None = None,
        evidence_source: str = 'oracle_verified',
        verification_outcome: str = 'passed',
        model_identity: str | None = None,
        query_text: str | None = None,
        header_hash: str | None = None,
        scope: str | None = None,
        kind: str | None = None,
        task_ids: tuple[str, ...] = (),
        source_group: str | None = None,
        rule_id: str | None = None,
        revision: int | None = None,
        trace_id: str | None = None,
        record_id: str | None = None,
        strength: float = 1.0,
        key: torch.Tensor | None = None,
        value: torch.Tensor | None = None,
        log_sigma: torch.Tensor | None = None,
    ) -> dict:
        """Persist verified call support or a versioned domain rule revision into ``ScopedExperienceKB``
        (and optional durable JSONL log), enforcing model identity and ``HeldAdmission`` fail-closed."""
        from .hkb_bridge import (
            EVIDENCE_SOURCES,
            ExperienceEntry,
            ScopedExperienceKB,
            VERIFICATION_OUTCOMES,
            check_scope,
        )

        site = str(site_id or '').strip()
        if not site:
            raise ValueError('site_id is required')
        ev_source = str(evidence_source or 'oracle_verified').strip()
        if ev_source not in EVIDENCE_SOURCES:
            raise ValueError(f'evidence_source must be one of {EVIDENCE_SOURCES}, got {ev_source!r}')
        outcome = str(verification_outcome or 'passed').strip()
        if outcome not in VERIFICATION_OUTCOMES:
            raise ValueError(f'verification_outcome must be one of {VERIFICATION_OUTCOMES}, got {outcome!r}')

        eff_model_identity = str(model_identity).strip() if model_identity else self.policy_sha
        if model_identity and eff_model_identity != self.policy_sha:
            raise ValueError(
                f'model_identity mismatch: got {eff_model_identity!r}, service policySha is {self.policy_sha!r}'
            )

        clean_lesson = str(lesson_text).strip() if lesson_text is not None else ''
        clean_result = str(verified_result).strip() if verified_result is not None else ''
        eff_text = clean_lesson or clean_result
        if not eff_text and not (outcome == 'failed_negative' and rule_id):
            raise ValueError('lesson_text or verified_result is required')

        eff_scope = check_scope(str(scope).strip() if scope else f'fn:{site}')
        eff_rule_id = str(rule_id).strip() if rule_id is not None and str(rule_id).strip() else None
        eff_revision = None if revision is None else int(revision)
        eff_kind = str(kind).strip() if kind else (
            'doc' if eff_rule_id else (
                'repair' if (outcome == 'repaired' or ev_source in ('human_correction', 'matched_repair')) else 'success'
            )
        )
        eff_tasks = tuple(dict.fromkeys(str(t).strip() for t in (task_ids or ()) if str(t).strip()))
        eff_source_group = str(source_group).strip() if source_group else None
        eff_trace_id = str(trace_id).strip() if trace_id else None
        eff_query = str(query_text).strip() if query_text else ''
        eff_header_hash = str(header_hash).strip() if header_hash else ''
        now_iso = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')

        kb = self.compiler.scoped_kb
        if kb is not None:
            # Fail-closed held/source-group check BEFORE encoding or writing anything.
            kb.admission.check(
                eff_tasks,
                what=f'support record for site {site!r}',
                source_groups=(eff_source_group,) if eff_source_group else (),
            )

        kb_written = False
        kb_res: dict = {
            'admitted': outcome != 'failed_negative',
            'retracted': False,
            'superseded': False,
            'record_id': record_id,
            'rule_id': eff_rule_id,
            'revision': eff_revision,
            'superseded_record_id': None,
            'generation': self._last_kb_generation,
        }

        if kb is not None and self._allow_kb_writes:
            if outcome == 'failed_negative' and eff_rule_id is None:
                kb_res = {
                    'admitted': False,
                    'retracted': False,
                    'superseded': False,
                    'reason': 'failed_negative',
                    'record_id': record_id,
                    'rule_id': None,
                    'revision': eff_revision,
                    'superseded_record_id': None,
                    'generation': self._last_kb_generation,
                }
            else:
                if outcome == 'failed_negative' and eff_rule_id is not None:
                    key_t = torch.zeros((kb.key_dim,), dtype=torch.float32)
                    val_t = torch.zeros((kb.value_dim,), dtype=torch.float32)
                    ls_t = None
                elif key is not None and value is not None:
                    key_t = key.detach().float().cpu()
                    val_t = value.detach().float().cpu()
                    ls_t = None if log_sigma is None else log_sigma.detach().float().cpu()
                else:
                    writer = self.compiler.writer
                    if writer is None:
                        raise ValueError(
                            'writing verified support to ScopedExperienceKB requires a loaded writer '
                            'or explicit key/value tensors'
                        )
                    enc_text = (
                        f'{eff_query}\n{eff_text}'
                        if (eff_query and eff_text and eff_query not in eff_text)
                        else (eff_text or eff_query or site)
                    )
                    with torch.no_grad():
                        if bool(getattr(self.compiler.head.config, 'variational_kb', False)) and hasattr(
                            writer, 'encode_experience_distribution'
                        ):
                            mu, ls, k_vec = writer.encode_experience_distribution(self.compiler.engine, [enc_text])
                            val_t = mu[0].detach().float().cpu()
                            ls_t = ls[0].detach().float().cpu()
                            key_t = k_vec[0].detach().float().cpu()
                        else:
                            z_vec, k_vec = writer.encode_experience_texts(self.compiler.engine, [enc_text])
                            val_t = z_vec[0].detach().float().cpu()
                            key_t = k_vec[0].detach().float().cpu()
                            ls_t = None

                kb_path = Path(kb.kb.path)
                admission = kb.admission
                key_dim = kb.key_dim
                value_dim = kb.value_dim
                index_kind = kb.kb.index_kind
                with self._lock:
                    with ScopedExperienceKB(
                        kb_path,
                        admission=admission,
                        key_dim=key_dim,
                        value_dim=value_dim,
                        index=index_kind,
                        readonly=False,
                    ) as writable_kb:
                        target_rev = eff_revision
                        if eff_rule_id is not None and target_rev is None:
                            row = writable_kb.kb.conn.execute(
                                'SELECT revision FROM experience_rules WHERE scope=? AND rule_id=?',
                                (eff_scope, eff_rule_id),
                            ).fetchone()
                            target_rev = (int(row[0]) + 1) if row is not None else 1
                        if record_id:
                            eff_rid = str(record_id)
                        elif eff_rule_id is not None:
                            eff_rid = f'rule:{eff_rule_id}:v{target_rev}'
                        else:
                            digest = hashlib.sha256(
                                f'{eff_scope}|{site}|{eff_trace_id or ""}|{eff_text}'.encode('utf-8')
                            ).hexdigest()[:16]
                            eff_rid = f'sup:{digest}'
                        entry = ExperienceEntry(
                            record_id=eff_rid,
                            scope=eff_scope,
                            key=key_t,
                            value=val_t,
                            text=eff_text,
                            task_ids=eff_tasks,
                            strength=float(strength),
                            kind=eff_kind,
                            log_sigma=ls_t,
                            site_id=site,
                            model_identity=eff_model_identity,
                            evidence_source=ev_source,
                            verification_outcome=outcome,
                            rule_id=eff_rule_id,
                            revision=target_rev,
                            source_group=eff_source_group,
                            trace_id=eff_trace_id,
                        )
                        kb_res = writable_kb.upsert_rule_or_support(
                            entry, expected_model_identity=self.policy_sha
                        )
                kb_written = bool(kb_res.get('admitted') or kb_res.get('retracted'))
                if kb_written:
                    reload_res = self.reload_kb()
                    kb_res['generation'] = reload_res.get('kbGeneration', kb_res.get('generation'))
        else:
            if not kb_res.get('record_id'):
                if eff_rule_id is not None:
                    kb_res['record_id'] = f'rule:{eff_rule_id}:v{eff_revision or 1}'
                else:
                    digest = hashlib.sha256(
                        f'{eff_scope}|{site}|{eff_trace_id or ""}|{eff_text}'.encode('utf-8')
                    ).hexdigest()[:16]
                    kb_res['record_id'] = f'sup:{digest}'

        if self._support_store_path is not None:
            durable_row = {
                'schema_version': 1,
                'record_id': kb_res.get('record_id'),
                'scope': eff_scope,
                'site_id': site,
                'header_hash': eff_header_hash,
                'model_identity': eff_model_identity,
                'evidence_source': ev_source,
                'query_text': eff_query,
                'verified_result': clean_result or eff_text,
                'lesson_text': eff_text,
                'verification_outcome': outcome,
                'task_id': eff_tasks[0] if eff_tasks else None,
                'task_ids': list(eff_tasks),
                'source_group': eff_source_group,
                'rule_id': eff_rule_id,
                'revision': kb_res.get('revision', eff_revision),
                'trace_id': eff_trace_id,
                'admitted_to_kb': bool(kb_written and kb_res.get('admitted')),
                'timestamp': now_iso,
            }
            with self._lock:
                _append_jsonl_atomic(self._support_store_path, durable_row)

        return {
            'ok': True,
            'admitted': bool(kb_res.get('admitted', False)),
            'kbWritten': bool(kb_written),
            'retracted': bool(kb_res.get('retracted', False)),
            'superseded': bool(kb_res.get('superseded', False)),
            'reason': kb_res.get('reason'),
            'recordId': kb_res.get('record_id'),
            'scope': eff_scope,
            'siteId': site,
            'modelIdentity': eff_model_identity,
            'evidenceSource': ev_source,
            'verificationOutcome': outcome,
            'ruleId': eff_rule_id,
            'revision': kb_res.get('revision', eff_revision),
            'supersededRecordId': kb_res.get('superseded_record_id'),
            'kbGeneration': kb_res.get('generation', self._last_kb_generation),
            'kbReloadCount': int(self._kb_reload_count),
        }

    def _serialize_hit(self, hit) -> dict:
        return {
            'recordId': hit.record_id,
            'scope': hit.scope,
            'text': hit.text,
            'kind': hit.kind,
            'taskIds': list(hit.task_ids),
            'similarity': round(float(hit.similarity), 6),
            'weight': round(float(hit.weight), 6),
            'siteId': hit.site_id,
            'modelIdentity': hit.model_identity,
            'evidenceSource': hit.evidence_source,
            'verificationOutcome': hit.verification_outcome,
            'ruleId': hit.rule_id,
            'revision': hit.revision,
            'sourceGroup': hit.source_group,
            'traceId': hit.trace_id,
        }

    def _query_support_locked(
        self,
        kb,
        *,
        query_text: str | None = None,
        scopes: tuple[str, ...] = ('natlang:global',),
        exclude_tasks: tuple[str, ...] = (),
        exclude_source_groups: tuple[str, ...] = (),
        top_k: int = 8,
        threshold: float = 0.0,
        null_mass: float = 0.1,
        model_identity: str | None = None,
        strict_model_identity: bool = False,
        rule_id: str | None = None,
        query_key: torch.Tensor | None = None,
    ) -> dict:
        if kb is None:
            return {'ok': True, 'hits': [], 'gate': 0.0, 'kbGeneration': None}
        eff_model_id = str(model_identity) if model_identity is not None else self.policy_sha
        if rule_id is not None and str(rule_id).strip():
            hits = []
            for sc in scopes:
                active = kb.get_active_rule(sc, str(rule_id).strip())
                if active is None:
                    continue
                if strict_model_identity:
                    if active.model_identity != eff_model_id:
                        continue
                elif active.model_identity is not None and active.model_identity != eff_model_id:
                    continue
                if exclude_tasks and (set(active.task_ids) & set(exclude_tasks)):
                    continue
                if exclude_source_groups and active.source_group in set(exclude_source_groups):
                    continue
                hits.append(self._serialize_hit(active))
            return {
                'ok': True,
                'hits': hits,
                'gate': 1.0 if hits else 0.0,
                'kbGeneration': kb.provenance().get('generation'),
            }
        if query_key is not None:
            q_vec = query_key.detach().float().cpu()
        else:
            writer = self.compiler.writer
            if writer is None:
                raise ValueError('query_support requires a loaded writer or explicit query_key')
            q_text = str(query_text or '').strip()
            if not q_text:
                raise ValueError('query_text or rule_id is required')
            with torch.no_grad():
                q_vec = writer.encode_query_texts(self.compiler.engine, [q_text])[0].detach().float().cpu()
        hits, gate = kb.retrieve(
            q_vec,
            scopes=list(scopes),
            exclude_tasks=set(exclude_tasks),
            exclude_source_groups=set(exclude_source_groups),
            top_k=int(top_k),
            threshold=float(threshold),
            null_mass=float(null_mass),
            model_identity=eff_model_id,
            strict_model_identity=bool(strict_model_identity),
        )
        return {
            'ok': True,
            'hits': [self._serialize_hit(h) for h in hits],
            'gate': round(float(gate), 6),
            'kbGeneration': kb.provenance().get('generation'),
        }

    def query_support(
        self,
        *,
        query_text: str | None = None,
        scopes: tuple[str, ...] = ('natlang:global',),
        exclude_tasks: tuple[str, ...] = (),
        exclude_source_groups: tuple[str, ...] = (),
        top_k: int = 8,
        threshold: float = 0.0,
        null_mass: float = 0.1,
        model_identity: str | None = None,
        strict_model_identity: bool = False,
        rule_id: str | None = None,
        query_key: torch.Tensor | None = None,
    ) -> dict:
        """Query persisted verified support or active domain rule revisions from ``ScopedExperienceKB``."""
        query_args = {
            'query_text': query_text,
            'scopes': tuple(scopes),
            'exclude_tasks': tuple(exclude_tasks),
            'exclude_source_groups': tuple(exclude_source_groups),
            'top_k': int(top_k),
            'threshold': float(threshold),
            'null_mass': float(null_mass),
            'model_identity': model_identity,
            'strict_model_identity': bool(strict_model_identity),
            'rule_id': rule_id,
            'query_key': query_key,
        }
        if self.compiler.scoped_kb is not None and threading.get_ident() != self._kb_owner_tid:
            fut: Future = Future()
            self._ensure_kb_worker().put(('query_support', query_args, fut))
            return fut.result()
        with self._lock:
            self._maybe_reload_owner_kb_locked()
            return self._query_support_locked(self.compiler.scoped_kb, **query_args)


def compile_site_from_body(service: CompiledSiteService, body: dict, *, owner: str | None = None) -> dict:
    """Validate a ``POST /v1/natlang/compile-site`` JSON body and run ``service.compile_site``."""
    if not isinstance(body, dict) or not body.get('site_id') or not body.get('header'):
        raise ValueError('site_id and header are required')
    return service.compile_site(
        site_id=str(body['site_id']),
        header=str(body['header']),
        messages=body.get('messages'),
        tools=body.get('tools'),
        partial_args_json=body.get('partial_args_json'),
        scopes=tuple(body.get('scopes') or ('natlang:global',)),
        exclude_tasks=tuple(body.get('exclude_tasks') or ()),
        scope_headers=tuple(body.get('scope_headers') or ()),
        support_traces=tuple(body.get('support_traces') or ()),
        query_text=body.get('query_text'),
        max_kb_slots=int(body.get('max_kb_slots') or 8),
        sample_variational=bool(body.get('sample_variational', False)),
        sample_retrieval=bool(body.get('sample_retrieval', False)),
        retrieval_temperature=float(body.get('retrieval_temperature', 0.25)),
        sample_seed=None if body.get('sample_seed') is None else int(body['sample_seed']),
        owner=owner,
        task_id=body.get('task_id') or body.get('taskId'),
        group=body.get('group'),
        rollout_id=body.get('rollout_id') or body.get('rolloutId'),
    )


def record_delayed_outcome_from_body(service: CompiledSiteService, body: dict) -> dict:
    """Validate a ``POST /v1/natlang/compile-site/outcome`` JSON body and run ``service.record_delayed_outcome``."""
    if not isinstance(body, dict):
        raise ValueError('JSON object body is required')
    raw_reward = body.get('reward')
    if raw_reward is None:
        if body.get('passed') is not None:
            raw_reward = 1.0 if bool(body['passed']) else 0.0
        else:
            raise ValueError('reward (or passed) is required')
    return service.record_delayed_outcome(
        reward=float(raw_reward),
        cache_key=body.get('cache_key') or body.get('cacheKey'),
        rollout_id=body.get('rollout_id') or body.get('rolloutId'),
        site_id=body.get('site_id') or body.get('siteId'),
        task_id=body.get('task_id') or body.get('taskId'),
        group=body.get('group'),
        split=str(body.get('split') or 'student_train'),
        passed=None if body.get('passed') is None else bool(body['passed']),
        variational_rollout=body.get('variational_rollout') or body.get('variationalRollout'),
    )


def record_verified_support_from_body(service: CompiledSiteService, body: dict) -> dict:
    """Validate a ``POST /v1/compiler/support/record`` JSON body and run ``service.record_verified_support``."""
    if not isinstance(body, dict) or not body.get('site_id'):
        raise ValueError('site_id is required')
    raw_tasks = body.get('task_ids')
    if raw_tasks is None and body.get('task_id'):
        raw_tasks = [body['task_id']]
    return service.record_verified_support(
        site_id=str(body['site_id']),
        lesson_text=body.get('lesson_text') if body.get('lesson_text') is not None else body.get('text'),
        verified_result=body.get('verified_result'),
        evidence_source=str(body.get('evidence_source') or 'oracle_verified'),
        verification_outcome=str(body.get('verification_outcome') or 'passed'),
        model_identity=body.get('model_identity'),
        query_text=body.get('query_text'),
        header_hash=body.get('header_hash'),
        scope=body.get('scope'),
        kind=body.get('kind'),
        task_ids=tuple(raw_tasks or ()),
        source_group=body.get('source_group'),
        rule_id=body.get('rule_id'),
        revision=None if body.get('revision') is None else int(body['revision']),
        trace_id=body.get('trace_id'),
        record_id=body.get('record_id'),
        strength=float(body.get('strength', 1.0)),
    )


def query_support_from_body(service: CompiledSiteService, body: dict) -> dict:
    """Validate a ``POST /v1/compiler/support/query`` JSON body and run ``service.query_support``."""
    if not isinstance(body, dict):
        raise ValueError('JSON object body is required')
    scopes = body.get('scopes')
    if not scopes and body.get('site_id'):
        scopes = [f"fn:{body['site_id']}", 'natlang:global']
    return service.query_support(
        query_text=body.get('query_text'),
        scopes=tuple(scopes or ('natlang:global',)),
        exclude_tasks=tuple(body.get('exclude_tasks') or ()),
        exclude_source_groups=tuple(body.get('exclude_source_groups') or ()),
        top_k=int(body.get('top_k') or 8),
        threshold=float(body.get('threshold', 0.0)),
        null_mass=float(body.get('null_mass', 0.1)),
        model_identity=body.get('model_identity'),
        strict_model_identity=bool(body.get('strict_model_identity', False)),
        rule_id=body.get('rule_id'),
    )


AUTO_KB_IVF_THRESHOLD = 2000


def resolve_t3_kb_index(index: str | None, scoped_kb_path: str | Path | None) -> str:
    """Resolve ``'auto'`` KB index mode: ``'ivf'`` for >= 2000 SQLite records, else ``'exact'``.

    Explicit modes (``'exact'``, ``'ivf'``, ``'hnsw'``) are preserved verbatim.
    """
    mode = str(index or 'auto')
    if mode != 'auto':
        return mode
    if scoped_kb_path is None:
        return 'exact'
    p = Path(scoped_kb_path)
    if not p.is_file():
        return 'exact'
    import sqlite3
    try:
        conn = sqlite3.connect(f'file:{p.resolve()}?mode=ro', uri=True)
        try:
            row = conn.execute('SELECT count(*) FROM records').fetchone()
            count = int(row[0]) if row else 0
        finally:
            conn.close()
        return 'ivf' if count >= AUTO_KB_IVF_THRESHOLD else 'exact'
    except Exception:
        return 'exact'


def _load_exclusion_ids_from_json(path: Path) -> set[str]:
    """Extract excluded task/source-group IDs from a domain ``exclusions.json`` or benchmark exclusions manifest."""
    ids: set[str] = set()
    if not path.is_file():
        return ids
    data = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(data, dict):
        return ids
    for key in ('excludedIds', 'excluded_ids', 'task_ids', 'slugs', 'db_ids', 'source_groups'):
        vals = data.get(key)
        if isinstance(vals, list):
            ids.update(str(v) for v in vals if v)
    benchmarks = data.get('benchmarks')
    if isinstance(benchmarks, dict):
        for binfo in benchmarks.values():
            if not isinstance(binfo, dict):
                continue
            for key in ('excluded_ids', 'task_ids', 'slugs', 'db_ids', 'source_groups', 'doc_ids', 'question_ids'):
                vals = binfo.get(key)
                if isinstance(vals, list):
                    ids.update(str(v) for v in vals if v)
    records = data.get('records')
    if isinstance(records, list):
        for rec in records:
            if not isinstance(rec, dict):
                continue
            rec_split = str(rec.get('split') or '').strip().lower()
            if rec_split not in ('', 'train'):
                if rec.get('id'):
                    ids.add(str(rec['id']))
                for sid in rec.get('source_ids') or ():
                    if sid:
                        ids.add(str(sid))
    return ids


def _discover_domain_exclusions_paths(scoped_kb_path: Path, exclusions_path: str | Path | None = None) -> list[Path]:
    paths: list[Path] = []
    if exclusions_path is not None:
        paths.append(Path(exclusions_path).resolve())
    resolved = Path(scoped_kb_path).resolve()
    for parent in resolved.parents:
        if parent.name == '.natlang':
            cand = parent / 'exclusions.json'
            if cand.is_file():
                paths.append(cand)
        cand_nl = parent / '.natlang' / 'exclusions.json'
        if cand_nl.is_file():
            paths.append(cand_nl)
    return list(dict.fromkeys(paths))


def _build_readonly_fail_closed_admission(
    scoped_kb_path: str | Path,
    *,
    exclusions_path: str | Path | None = None,
    repo_root: str | Path | None = None,
):
    """Build a fail-closed ``HeldAdmission`` for a read-only ``ScopedExperienceKB`` when no admission JSONL is given.

    Unions excluded IDs/source-groups from:
      1. Domain ``.natlang/exclusions.json`` (auto-discovered via ``scoped_kb_path.parents`` or ``exclusions_path``)
      2. ``training/public-10x-benchmark-exclusions.json`` and ``training/source-split-reservations.json``
      3. All registered held manifests via ``held_eval.held_manifests()``
    Any stored KB task ID or record ``source_group`` matching any excluded ID/group is strictly refused.
    """
    import sqlite3
    from .hkb_bridge import HeldAdmission, META
    from ..rl import held_eval

    kb_path = Path(scoped_kb_path).resolve()
    repo = Path(repo_root).resolve() if repo_root is not None else Path(__file__).resolve().parents[4]

    excluded: set[str] = set()
    excluded_groups: set[str] = set()

    for excl_file in _discover_domain_exclusions_paths(kb_path, exclusions_path=exclusions_path):
        file_ids = _load_exclusion_ids_from_json(excl_file)
        excluded.update(file_ids)
        excluded_groups.update(file_ids)

    for rel in (
        'training/public-10x-benchmark-exclusions.json',
        'training/source-split-reservations.json',
    ):
        manifest_file = repo / rel
        if manifest_file.is_file():
            file_ids = _load_exclusion_ids_from_json(manifest_file)
            excluded.update(file_ids)
            excluded_groups.update(file_ids)

    stored_task_ids: set[str] = set()
    stored_source_groups: set[str] = set()
    stored_rows: list[dict] = []
    if kb_path.is_file():
        conn = sqlite3.connect(f'file:{kb_path}?mode=ro', uri=True)
        try:
            has_rt = conn.execute("SELECT 1 FROM sqlite_master WHERE name='record_tasks'").fetchone()
            if has_rt:
                for (tid,) in conn.execute('SELECT DISTINCT task_id FROM record_tasks ORDER BY task_id'):
                    if tid:
                        tid_s = str(tid)
                        stored_task_ids.add(tid_s)
                        stored_rows.append({'id': tid_s})
            has_rec = conn.execute("SELECT 1 FROM sqlite_master WHERE name='records'").fetchone()
            if has_rec:
                cols = {row[1] for row in conn.execute('PRAGMA table_info(records)')}
                if 'metadata' in cols:
                    for (raw_meta,) in conn.execute('SELECT metadata FROM records WHERE metadata IS NOT NULL'):
                        try:
                            meta = json.loads(raw_meta) if isinstance(raw_meta, str) else None
                        except Exception:
                            meta = None
                        if not isinstance(meta, dict):
                            continue
                        exp_meta = meta.get(META) if isinstance(meta.get(META), dict) else meta
                        sg = exp_meta.get('source_group') if isinstance(exp_meta, dict) else None
                        if sg:
                            sg_s = str(sg)
                            stored_source_groups.add(sg_s)
                            stored_rows.append({'id': sg_s, 'source_group': sg_s})
        finally:
            conn.close()

    try:
        manifest_excl = held_eval.training_exclusion_ids(stored_rows, repo=repo)
        excluded.update(str(x) for x in manifest_excl if x)
        for _role, mpath in held_eval.held_manifests(repo=repo):
            try:
                excluded_groups.update(str(g) for g in held_eval.held_source_groups(mpath) if g)
            except Exception:
                pass
            try:
                m_ids = held_eval.exclusion_ids(mpath, stored_rows)
                excluded.update(str(x) for x in m_ids if x)
            except Exception:
                pass
    except Exception:
        pass

    for sg in sorted(stored_source_groups):
        if sg in excluded_groups or sg in excluded:
            raise ValueError(
                f'refusing to open {kb_path}: source_group {sg!r} belongs to a held split/source group'
            )

    known = frozenset(stored_task_ids - excluded)
    return HeldAdmission(
        known=known,
        excluded=frozenset(excluded),
        excluded_source_groups=frozenset(excluded_groups),
    )


def load_t3_kb_and_projector(
    *,
    scoped_kb_path: str | Path | None = None,
    kb_admission_rows: str | Path | None = None,
    exclusions_path: str | Path | None = None,
    native_query_projector_path: str | Path | None = None,
    key_dim: int = 128,
    value_dim: int = 256,
    device: str = 'cpu',
    index: str = 'auto',
    immutable: bool = False,
):
    """Load optional fail-closed ``ScopedExperienceKB`` and ``NativeQueryProjector`` for T3 serving."""
    scoped_kb = None
    nqp = None
    if scoped_kb_path is not None:
        from .hkb_bridge import HeldAdmission, ScopedExperienceKB
        if kb_admission_rows is not None:
            admission = HeldAdmission.from_rows(kb_admission_rows)
        else:
            admission = _build_readonly_fail_closed_admission(
                scoped_kb_path,
                exclusions_path=exclusions_path,
            )
        resolved_index = resolve_t3_kb_index(index, scoped_kb_path)
        scoped_kb = ScopedExperienceKB(
            scoped_kb_path, admission=admission, key_dim=int(key_dim), value_dim=int(value_dim), readonly=True, index=resolved_index, immutable=immutable,
        )
    if native_query_projector_path is not None:
        from .native_query import NativeQueryProjector
        ckpt = torch.load(native_query_projector_path, map_location='cpu', weights_only=True)
        nqp = NativeQueryProjector(
            tap_dims=tuple(ckpt['tap_dims']),
            key_dim=int(ckpt['key_dim']),
            hidden_dim=int(ckpt['hidden_dim']),
            tap_source=str(ckpt.get('tap_source', 'state')),
            input_text=str(ckpt.get('input_text', 'header')),
            tap_names=tuple(ckpt.get('tap_names') or ()),
        ).to(device)
        nqp.load_state_dict(ckpt['state_dict'], strict=True)
        nqp.eval()
    return scoped_kb, nqp


def load_t3_seed_kb(
    seed_kb_path: str | Path | None = None,
    *,
    scopes: tuple[str, ...] = ('agentic',),
    key_dim: int = 128,
    value_dim: int = 256,
    index: str = 'ivf',
    immutable: bool = False,
):
    """Load an optional pre-embedded read-only ``000000002`` ``SeedKnowledgeBase`` for T3 serving."""
    if seed_kb_path is None:
        return None
    from .hkb_bridge import SeedKnowledgeBase
    return SeedKnowledgeBase(
        seed_kb_path,
        scopes=tuple(str(s) for s in (scopes or ('agentic',))),
        key_dim=int(key_dim),
        value_dim=int(value_dim),
        index=str(index or 'ivf'), immutable=immutable,
    )


def make_http_server(service: CompiledSiteService, host: str = '127.0.0.1', port: int = 8775) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def _send_json(self, code: int, body: dict):
            raw = json.dumps(body).encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path in ('/health', '/v1/natlang/compile-site/health'):
                self._send_json(200, service.health_payload())
                return
            self._send_json(404, {'error': 'not found'})

        def do_POST(self):
            if self.path == '/v1/natlang/compile-site/reload-kb':
                try:
                    self._send_json(200, service.reload_kb())
                except Exception as exc:
                    self._send_json(500, {'error': str(exc)})
                return
            if self.path in ('/v1/compiler/support/record', '/v1/natlang/compile-site/support/record'):
                length = int(self.headers.get('Content-Length') or 0)
                try:
                    body = json.loads(self.rfile.read(length).decode('utf-8') if length else '{}')
                    try:
                        res = record_verified_support_from_body(service, body)
                    except ValueError as exc:
                        self._send_json(400, {'error': str(exc)})
                        return
                    self._send_json(200, res)
                except Exception as exc:
                    self._send_json(500, {'error': str(exc)})
                return
            if self.path in ('/v1/compiler/support/query', '/v1/natlang/compile-site/support/query'):
                length = int(self.headers.get('Content-Length') or 0)
                try:
                    body = json.loads(self.rfile.read(length).decode('utf-8') if length else '{}')
                    try:
                        res = query_support_from_body(service, body)
                    except ValueError as exc:
                        self._send_json(400, {'error': str(exc)})
                        return
                    self._send_json(200, res)
                except Exception as exc:
                    self._send_json(500, {'error': str(exc)})
                return
            if self.path == '/v1/natlang/compile-site/outcome':
                length = int(self.headers.get('Content-Length') or 0)
                try:
                    body = json.loads(self.rfile.read(length).decode('utf-8') if length else '{}')
                    try:
                        res = record_delayed_outcome_from_body(service, body)
                    except ValueError as exc:
                        self._send_json(400, {'error': str(exc)})
                        return
                    self._send_json(200, res)
                except Exception as exc:
                    self._send_json(500, {'error': str(exc)})
                return
            if self.path != '/v1/natlang/compile-site':
                self._send_json(404, {'error': 'not found'})
                return
            length = int(self.headers.get('Content-Length') or 0)
            try:
                body = json.loads(self.rfile.read(length).decode('utf-8') if length else '{}')
                try:
                    res = compile_site_from_body(service, body)
                except ValueError as exc:
                    self._send_json(400, {'error': str(exc)})
                    return
                self._send_json(200, res)
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

    return ThreadingHTTPServer((host, int(port)), Handler)


def main(argv=None):
    parser = argparse.ArgumentParser(description='Mode-P T3 compiled-site HTTP server')
    parser.add_argument('--state', type=Path, required=True, help='T2 learner-state.pt or best-compiler-state.pt checkpoint')
    parser.add_argument('--checkpoint', type=Path, required=True, help='Base policy native checkpoint')
    parser.add_argument('--base', type=Path, required=True, help='Base HF model dir')
    parser.add_argument('--release-root', type=Path, required=True, help='Cache directory for compiled releases')
    parser.add_argument('--actor-store-dir', type=Path, default=None, help='Shared serving actor TensorStore directory')
    parser.add_argument('--scoped-kb', type=Path, default=None, help='Optional ScopedExperienceKB SQLite database')
    parser.add_argument('--kb-admission-rows', type=Path, default=None, help='Pool rows JSONL for HeldAdmission check')
    parser.add_argument('--seed-kb', type=Path, default=None,
                        help='Optional pre-embedded 000000002 spatial SeedKnowledgeBase SQLite database')
    parser.add_argument('--seed-kb-scopes', nargs='+', default=['agentic'],
                        help='Scopes queried in --seed-kb (default: agentic)')
    parser.add_argument('--seed-kb-index', default='ivf', choices=('ivf', 'exact', 'hnsw'),
                        help='Index mode for --seed-kb (default: ivf)')
    parser.add_argument('--native-query-projector', type=Path, default=None, help='Distilled native_query_projector.pt')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8775)
    parser.add_argument('--device', default='cuda')
    parser.add_argument('--dtype', default='bfloat16')
    parser.add_argument('--max-cache-entries', type=int, default=256,
                        help='Max compiled-site LRU entries in RAM/disk (0 = unbounded opt-out)')
    parser.add_argument('--max-header-cache-entries', type=int, default=128,
                        help='Max cached static site header prefill states')
    parser.add_argument('--no-cleanup-evicted-releases', dest='cleanup_evicted_releases', action='store_false',
                        default=True, help='Keep evicted releaseDir folders on disk instead of removing them')
    parser.add_argument('--support-store', type=Path, default=None,
                        help='Optional durable JSONL audit/support log written atomically by /v1/compiler/support/record')
    parser.add_argument('--t3-kb-rollout-log', '--kb-rollout-log', dest='t3_kb_rollout_log', type=Path, default=None,
                        help='Optional JSONL rollout log written by /v1/natlang/compile-site/outcome for Variational KB-Only RL')
    args = parser.parse_args(argv)
    saved_meta = torch.load(args.state, map_location='cpu', weights_only=False)
    cfg_meta = CompiledSiteConfig.from_dict(saved_meta['config'])
    scoped_kb, nqp = load_t3_kb_and_projector(
        scoped_kb_path=args.scoped_kb,
        kb_admission_rows=args.kb_admission_rows,
        native_query_projector_path=args.native_query_projector,
        key_dim=cfg_meta.key_dim,
        value_dim=cfg_meta.value_dim,
        device=args.device,
    )
    seed_kb = load_t3_seed_kb(
        args.seed_kb,
        scopes=tuple(args.seed_kb_scopes),
        key_dim=cfg_meta.key_dim,
        value_dim=cfg_meta.value_dim,
        index=args.seed_kb_index,
    )
    service = CompiledSiteService.from_t2_state(
        state_path=args.state, checkpoint=args.checkpoint, base=args.base,
        release_root=args.release_root, actor_store_dir=args.actor_store_dir,
        device=args.device, dtype=args.dtype, scoped_kb=scoped_kb, seed_kb=seed_kb, native_query_projector=nqp,
        max_cache_entries=args.max_cache_entries,
        max_header_cache_entries=args.max_header_cache_entries,
        cleanup_evicted_releases=args.cleanup_evicted_releases,
        support_store_path=args.support_store,
        kb_rollout_log=args.t3_kb_rollout_log,
    )
    server = make_http_server(service, host=args.host, port=args.port)
    print(json.dumps({'serving': f'http://{args.host}:{args.port}', **service.health_payload()}), flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()
        service.close()
        if scoped_kb is not None:
            scoped_kb.close()
        if seed_kb is not None:
            seed_kb.close()


if __name__ == '__main__':
    main()
