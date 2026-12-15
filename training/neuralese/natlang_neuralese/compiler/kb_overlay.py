"""Transactional copy-on-write overlay & dual-view bridge for ``ScopedExperienceKB`` + ``NatlangLibrarian``.

Provides four capabilities required by the AI-as-Function supervisor workbench and co-evolution loop:
  1. **Ephemeral copy-on-write overlays (``branch`` / ``commit`` / ``rollback``):** Speculative KB edits
     inside directory-reducer proposals or Stage 3 RL episodes run against a full ``ScopedExperienceKB``
     SQLite copy (preserving fail-closed ``HeldAdmission`` and pre-top-k ``exclude_tasks``) without ever
     mutating the shared persistent KB until explicitly committed.
  2. **Dual-view curation (Stage-A text + Stage-C variational slots):** Every accepted edit stores both
     the clean text lesson (consumed by generic models / Inkling / audit) and its variational
     ``(mu, log_sigma, key)`` representation from the active writer (consumed by ``PerCallNeuralHKBCompiler``).
  3. **Writer-space provenance & generation-swap re-encoding:** Records ``writer_identity`` per entry,
     verifies key-space compatibility before serving, and cleanly re-encodes stored text lessons when
     upgrading to a new ``LFM3`` generation's writer.
  4. **Scope & promotion hygiene:** Enforces ``repo:<sha>`` / ``fn:<siteId>`` scope + ``task_ids``
     provenance on supervisor-authored dev lessons and blocks unconfirmed promotion to ``group:*`` or
     ``natlang:global`` unless explicitly authorized after confirmation passes.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
import hashlib
import json
import shutil
import sqlite3
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import torch

from .hkb_bridge import (
    ExperienceEntry,
    HeldAdmission,
    META,
    TASKS,
    RetrievedExperience,
    ScopedExperienceKB,
    check_scope,
    record_key,
)
from .librarian import LIBRARIAN_ACTIONS, LibrarianDecision, bayesian_merge_gaussians


EncodeFn = Callable[[str], tuple[torch.Tensor, torch.Tensor, torch.Tensor]]
"""Maps lesson text -> ``(key [key_dim], mu [value_dim], log_sigma [value_dim])``."""


def default_deterministic_text_encoder(key_dim: int = 128, value_dim: int = 256) -> EncodeFn:
    """Deterministic unit-norm bag-of-trigrams fallback encoder for Stage-A/test overlays without a neural writer."""

    def _encode(text: str) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        norm = ' '.join(str(text or '').lower().split())
        key = torch.zeros(key_dim, dtype=torch.float32)
        mu = torch.zeros(value_dim, dtype=torch.float32)
        if not norm:
            key[0] = 1.0
            mu[0] = 1.0
        else:
            padded = f'  {norm}  '
            for i in range(max(1, len(padded) - 2)):
                gram = padded[i:i + 3].encode('utf-8')
                h = hashlib.blake2b(gram, digest_size=8).digest()
                idx_k = int.from_bytes(h[:4], 'little') % key_dim
                idx_v = int.from_bytes(h[4:], 'little') % value_dim
                sign = 1.0 if (h[0] & 1) else -1.0
                key[idx_k] += sign
                mu[idx_v] += sign
            kn = float(key.norm().item())
            mn = float(mu.norm().item())
            key = key / max(kn, 1e-6)
            mu = mu / max(mn, 1e-6)
        log_sigma = torch.full((value_dim,), -1.0, dtype=torch.float32)
        return key, mu, log_sigma

    return _encode


@dataclass(frozen=True)
class OverlayEditRecord:
    action: str
    scope: str
    record_id: str
    text: str
    kind: str
    task_ids: tuple[str, ...]
    site_id: str | None
    writer_identity: str
    target_record_id: str | None = None
    source_group: str | None = None


def _ensure_writer_provenance_table(conn: sqlite3.Connection) -> None:
    conn.execute(
        'CREATE TABLE IF NOT EXISTS experience_writer_provenance ('
        'scope TEXT NOT NULL, record_id TEXT NOT NULL, writer_identity TEXT NOT NULL, '
        'updated_at REAL NOT NULL, PRIMARY KEY (scope, record_id))'
    )
    conn.commit()


def _copy_sqlite_db(src_path: Path, dst_path: Path) -> None:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(str(src_path)) as src_conn, sqlite3.connect(str(dst_path)) as dst_conn:
        src_conn.backup(dst_conn)


class TransactionalKBOverlay:
    """Copy-on-write transactional overlay over a ``ScopedExperienceKB``.

    All reads and speculative mutations execute against an isolated SQLite overlay copy.
    Nothing reaches ``parent_kb`` until ``commit()`` is called; ``rollback()`` discards the
    overlay cleanly.
    """

    def __init__(
        self,
        parent_kb: ScopedExperienceKB | None,
        *,
        admission: HeldAdmission,
        writer_identity: str = 'stage-a-deterministic/v1',
        encode_fn: EncodeFn | None = None,
        key_dim: int | None = None,
        value_dim: int | None = None,
        allow_shared_scope_writes: bool = False,
        require_task_ids: bool = True,
        work_dir: str | Path | None = None,
    ) -> None:
        self.parent_kb = parent_kb
        self.admission = admission
        self.writer_identity = str(writer_identity)
        self.key_dim = int(key_dim if key_dim is not None else (parent_kb.key_dim if parent_kb is not None else 128))
        self.value_dim = int(value_dim if value_dim is not None else (parent_kb.value_dim if parent_kb is not None else 256))
        self.encode_fn: EncodeFn = encode_fn or default_deterministic_text_encoder(self.key_dim, self.value_dim)
        self.allow_shared_scope_writes = bool(allow_shared_scope_writes)
        self.require_task_ids = bool(require_task_ids)
        self._closed = False
        self._committed = False
        self._journal: list[OverlayEditRecord] = []

        self._tmp_dir = Path(tempfile.mkdtemp(prefix='natlang-kb-overlay-', dir=str(work_dir) if work_dir else None))
        self._overlay_path = self._tmp_dir / 'overlay.sqlite'
        if parent_kb is not None and Path(parent_kb.kb.path).exists():
            _copy_sqlite_db(Path(parent_kb.kb.path), self._overlay_path)

        self._local = threading.local()
        self._base_generation = self.overlay_kb.kb.generation
        self._changed: set[tuple[str, str]] = set()
        self._savepoint_seq = 0
        self._savepoints: dict[str, tuple[int, Path, list[OverlayEditRecord], set[tuple[str, str]]]] = {}
        self._lock = threading.RLock()
        _ensure_writer_provenance_table(self.overlay_kb.kb.conn)

    @property
    def journal(self) -> tuple[OverlayEditRecord, ...]:
        return tuple(self._journal)

    @property
    def digest(self) -> str:
        payload = json.dumps(
            {
                'writer': self.writer_identity,
                'journal': [asdict(item) for item in self._journal],
                'generation': self.overlay_kb.kb.generation,
                'database': self.overlay_kb.kb.database_id,
            },
            sort_keys=True,
        ).encode('utf-8')
        return hashlib.sha256(payload).hexdigest()

    def _assert_open(self) -> None:
        if self._closed:
            raise RuntimeError('TransactionalKBOverlay is already closed')

    @property
    def overlay_kb(self) -> ScopedExperienceKB:
        """Each HTTP worker owns its connection. Direct callers keep their own."""
        self._assert_open()
        if not hasattr(self._local, 'kb'):
            self._local.kb = ScopedExperienceKB(
                self._overlay_path, admission=self.admission, key_dim=self.key_dim,
                value_dim=self.value_dim, readonly=False,
            )
        return self._local.kb

    def _release_connection(self) -> None:
        if hasattr(self._local, 'kb'):
            self._local.kb.close()
            del self._local.kb

    def _check_scope_write_policy(self, scope: str) -> str:
        checked = check_scope(scope)
        if not self.allow_shared_scope_writes and (
            checked == 'natlang:global'
            or checked.startswith('group:')
            or checked.startswith('domain:')
            or checked.startswith('pkg:')
        ):
            raise PermissionError(
                f'refusing unconfirmed write to shared scope {checked!r} inside ephemeral overlay; '
                'write to repo:<sha> or fn:<siteId> during dev/RL and promote only after confirmation passes'
            )
        return checked

    def _record_writer_provenance(self, kb: ScopedExperienceKB, scope: str, record_id: str, writer_id: str) -> None:
        _ensure_writer_provenance_table(kb.kb.conn)
        kb.kb.conn.execute(
            'INSERT INTO experience_writer_provenance (scope, record_id, writer_identity, updated_at) '
            'VALUES (?, ?, ?, ?) '
            'ON CONFLICT(scope, record_id) DO UPDATE SET writer_identity=excluded.writer_identity, '
            'updated_at=excluded.updated_at',
            (scope, record_id, writer_id, time.time()),
        )
        kb.kb.conn.commit()

    def retrieve(
        self,
        query_text: str,
        *,
        scopes: Sequence[str],
        exclude_tasks: Sequence[str] = (),
        top_k: int = 8,
        threshold: float = 0.0,
    ) -> list[dict[str, Any]]:
        """Retrieve scoped experience entries with fail-closed pre-top-k ``exclude_tasks``."""
        self._assert_open()
        query_key, _, _ = self.encode_fn(query_text)
        hits, _gate = self.overlay_kb.retrieve(
            query_key,
            scopes=tuple(scopes),
            exclude_tasks=tuple(exclude_tasks),
            top_k=int(top_k),
            threshold=float(threshold),
        )
        out: list[dict[str, Any]] = []
        for hit in hits:
            uses, ema_lift = self.overlay_kb.get_entry_outcome(hit.scope, hit.record_id)
            out.append({
                'recordId': hit.record_id,
                'scope': hit.scope,
                'kind': hit.kind,
                'text': hit.text,
                'taskIds': list(hit.task_ids),
                'similarity': float(hit.similarity),
                'weight': float(hit.weight),
                'uses': int(uses),
                'observedLift': None if ema_lift is None else float(ema_lift),
            })
        return out

    def curate(
        self,
        *,
        action: str,
        scope: str,
        lesson_text: str,
        task_ids: Sequence[str],
        kind: str = 'repair',
        record_id: str | None = None,
        target_record_id: str | None = None,
        site_id: str | None = None,
        source_group: str | None = None,
    ) -> dict[str, Any]:
        """Execute a discrete ``NatlangLibrarian`` edit (``SKIP | ADD_NEW | MERGE | REPLACE``) in dual view."""
        self._assert_open()
        act = str(action).upper().strip()
        if act not in LIBRARIAN_ACTIONS:
            raise ValueError(f'action must be one of {LIBRARIAN_ACTIONS}, got {action!r}')
        if act == 'SKIP':
            return {'action': 'SKIP', 'applied': False, 'digest': self.digest}

        checked_scope = self._check_scope_write_policy(scope)
        clean_tasks = tuple(sorted({str(t).strip() for t in task_ids if str(t).strip()}))
        if self.require_task_ids and not clean_tasks:
            raise ValueError('supervisor-authored KB entries must carry non-empty task_ids for exclude_tasks hygiene')
        clean_text = str(lesson_text).strip()
        if not clean_text:
            raise ValueError('lesson_text must be non-empty for ADD_NEW/MERGE/REPLACE')

        # Enforce HeldAdmission explicitly before touching storage.
        self.admission.check(
            clean_tasks,
            what=f'overlay curate {act}',
            source_groups=(source_group,) if source_group else (),
        )

        key, mu, log_sigma = self.encode_fn(clean_text)
        rid = str(record_id or target_record_id or f'ov-{hashlib.sha256((checked_scope + clean_text).encode()).hexdigest()[:12]}')

        if act == 'ADD_NEW':
            if self.overlay_kb.kb.fetch_records([record_key(checked_scope, rid)], scope=checked_scope):
                raise ValueError('Record already exists. Use MERGE or REPLACE.')
            entry = ExperienceEntry(
                record_id=rid,
                scope=checked_scope,
                kind=kind,
                text=clean_text,
                key=key,
                value=mu,
                task_ids=clean_tasks,
                site_id=site_id,
                source_group=source_group,
                log_sigma=log_sigma,
            )
            self.overlay_kb.add(entry)
            self._record_writer_provenance(self.overlay_kb, checked_scope, rid, self.writer_identity)
        else:
            if not target_record_id:
                raise ValueError(f'{act} requires target_record_id')
            rid = str(target_record_id)
            records = self.overlay_kb.kb.fetch_records([record_key(checked_scope, rid)], scope=checked_scope)
            if not records:
                raise ValueError(f'{act} requires an existing record in this scope')
            if act == 'MERGE':
                prior = self.overlay_kb.get_entry_variational(checked_scope, rid)
                old_mu = records[0].value
                old_ls = prior['log_sigma'] if prior is not None else None
                if old_ls is None:
                    old_ls = torch.full_like(old_mu, -1.4)
                mu, log_sigma = bayesian_merge_gaussians(old_mu, old_ls, mu, log_sigma)
                key = torch.nn.functional.normalize(records[0].key + key, dim=-1)
            self.overlay_kb.update_entry_payload(
                checked_scope, rid, new_value=mu, new_log_sigma=log_sigma,
                new_key=key, new_text=clean_text, add_task_ids=clean_tasks,
            )
            self._record_writer_provenance(self.overlay_kb, checked_scope, rid, self.writer_identity)
        self.overlay_kb.add_experience_view(checked_scope, rid, clean_text, task_id=clean_tasks[0] if clean_tasks else None)
        self._changed.add((checked_scope, rid))

        edit = OverlayEditRecord(
            action=act,
            scope=checked_scope,
            record_id=rid,
            text=clean_text,
            kind=kind,
            task_ids=clean_tasks,
            site_id=site_id,
            writer_identity=self.writer_identity,
            target_record_id=target_record_id,
            source_group=source_group,
        )
        self._journal.append(edit)
        return {'action': act, 'applied': True, 'recordId': rid, 'scope': checked_scope, 'digest': self.digest}

    def record_outcome(
        self,
        entries: Sequence[tuple[str, str]],
        *,
        reward: float,
        baseline_reward: float = 0.0,
    ) -> int:
        """Record live empirical outcome lift for injected overlay entries."""
        self._assert_open()
        for scope, _ in entries:
            self._check_scope_write_policy(scope)
        summary = self.overlay_kb.record_outcomes(list(entries), reward=float(reward), baseline_reward=float(baseline_reward))
        self._changed.update((scope, rid) for scope, rid in entries if f'{scope}:{rid}' in summary)
        return len(summary)

    def check_writer_compatibility(self, expected_writer_identity: str | None = None) -> dict[str, Any]:
        """Verify all entries in the overlay match ``expected_writer_identity`` (one key/value space)."""
        self._assert_open()
        expected = str(expected_writer_identity or self.writer_identity)
        _ensure_writer_provenance_table(self.overlay_kb.kb.conn)
        rows = self.overlay_kb.kb.conn.execute(
            'SELECT scope, record_id, writer_identity FROM experience_writer_provenance'
        ).fetchall()
        mismatched = [
            {'scope': r[0], 'recordId': r[1], 'writerIdentity': r[2]}
            for r in rows
            if str(r[2]) != expected
        ]
        return {
            'compatible': len(mismatched) == 0,
            'expectedWriter': expected,
            'checkedEntries': len(rows),
            'mismatched': mismatched,
        }

    def reencode_text_lessons(self, new_encode_fn: EncodeFn, new_writer_identity: str) -> dict[str, Any]:
        """Re-encode all stored Stage-A text lessons into a new generation's writer key/value space."""
        self._assert_open()
        rows = self.overlay_kb.kb.conn.execute('SELECT scope, metadata FROM records').fetchall()
        pending = []
        for scope, meta_raw in rows:
            meta_obj = json.loads(meta_raw) if isinstance(meta_raw, str) else {}
            inner = meta_obj.get(META) if isinstance(meta_obj, dict) else None
            if not isinstance(inner, dict):
                continue
            rid = inner.get('record_id')
            text = inner.get('text')
            if not rid or not text:
                continue
            self._check_scope_write_policy(scope)
            key, mu, log_sigma = new_encode_fn(str(text))
            for vec, size in ((key, self.key_dim), (mu, self.value_dim), (log_sigma, self.value_dim)):
                if vec.shape != (size,) or not torch.isfinite(vec).all():
                    raise ValueError('Invalid lesson encoding. Check writer dimensions and finite values.')
            pending.append((scope, rid, text, key, mu, log_sigma))
        for scope, rid, text, key, mu, log_sigma in pending:
            self.overlay_kb.update_entry_payload(
                str(scope),
                str(rid),
                new_value=mu,
                new_log_sigma=log_sigma,
                new_key=key,
                new_text=str(text),
            )
            self._record_writer_provenance(self.overlay_kb, str(scope), str(rid), str(new_writer_identity))
            self._changed.add((str(scope), str(rid)))
        self.encode_fn = new_encode_fn
        self.writer_identity = str(new_writer_identity)
        return {'reencoded': len(pending), 'writerIdentity': self.writer_identity, 'digest': self.digest}

    def commit(self, *, promote_to_parent: bool = True) -> dict[str, Any]:
        """Publish the exact verified records and auxiliary state in one parent transaction."""
        self._assert_open()
        applied = 0
        if promote_to_parent and self.parent_kb is not None and self._changed:
            parent = self.parent_kb
            if parent._readonly:
                raise PermissionError('Cannot promote into a read-only KB')
            with ScopedExperienceKB(parent.kb.path, admission=parent.admission,
                                    key_dim=self.key_dim, value_dim=self.value_dim) as target:
                _ensure_writer_provenance_table(target.kb.conn)
                with target.kb.transaction():
                    source = self.overlay_kb.kb
                    if target.kb.database_id != source.database_id or target.kb.generation != self._base_generation:
                        raise RuntimeError('Parent KB changed. Rehearse edits against a fresh overlay.')
                    for edit in self._journal:
                        parent.admission.check(edit.task_ids, what='overlay promotion',
                                               source_groups=(edit.source_group,) if edit.source_group else ())
                    records = []
                    for scope, rid in sorted(self._changed):
                        self._check_scope_write_policy(scope)
                        rec, = source.fetch_records([record_key(scope, rid)], scope=scope)
                        parent.admission.check(rec.metadata.get(TASKS, ()), what='overlay promotion')
                        records.append(rec)
                    target.kb.upsert(records)
                    # Preserve the reviewed posterior, evidence, writer, and outcomes.
                    # Replaying text would resample the encoder and lose merged values.
                    for table in ('experience_variational', 'experience_views', 'experience_drift',
                                  'experience_outcomes', 'experience_writer_provenance'):
                        for pair in sorted(self._changed):
                            where = ' WHERE scope=? AND record_id=?'
                            rows = source.conn.execute(f'SELECT * FROM {table}' + where, pair).fetchall()
                            target.kb.conn.execute(f'DELETE FROM {table}' + where, pair)
                            if rows:
                                placeholders = ','.join('?' for _ in rows[0])
                                target.kb.conn.executemany(f'INSERT INTO {table} VALUES ({placeholders})', rows)
                    applied = len(self._changed)
        self._committed = True
        self.close()
        return {'committed': True, 'applied': applied}

    def savepoint(self, name: str | None = None) -> dict[str, Any]:
        """Capture an isolated per-edit savepoint so a single edit can be rolled back without discarding earlier edits."""
        self._assert_open()
        self._savepoint_seq += 1
        order = self._savepoint_seq
        sp_name = str(name).strip() if name and str(name).strip() else f'sp-{order}'
        # Flush and close active connection before backing up SQLite state.
        _ = self.overlay_kb
        self._release_connection()
        sp_path = self._tmp_dir / f'savepoint-{order}.sqlite'
        _copy_sqlite_db(self._overlay_path, sp_path)
        self._savepoints[sp_name] = (order, sp_path, list(self._journal), set(self._changed))
        return {'savepoint': sp_name, 'digest': self.digest}

    def rollback_to_savepoint(self, savepoint: str) -> dict[str, Any]:
        """Restore overlay state to a named savepoint without discarding earlier uncommitted edits."""
        self._assert_open()
        target = self._savepoints.get(str(savepoint))
        if target is None:
            raise ValueError(f'Unknown KB savepoint {savepoint!r}')
        order, sp_path, saved_journal, saved_changed = target
        discarded = max(0, len(self._journal) - len(saved_journal))
        self._release_connection()
        _copy_sqlite_db(sp_path, self._overlay_path)
        self._journal = list(saved_journal)
        self._changed = set(saved_changed)
        for key in list(self._savepoints.keys()):
            sp_order, path, _, _ = self._savepoints[key]
            if sp_order >= order:
                self._savepoints.pop(key, None)
                if path.exists():
                    path.unlink()
        return {'rolledBack': True, 'discarded': discarded, 'digest': self.digest}

    def snapshot_entries(self) -> list[dict[str, Any]]:
        """Return all stored experience entries currently in the overlay for serving-bundle export."""
        self._assert_open()
        rows = self.overlay_kb.kb.conn.execute('SELECT scope, metadata FROM records').fetchall()
        out: list[dict[str, Any]] = []
        for scope, meta_raw in rows:
            meta_obj = json.loads(meta_raw) if isinstance(meta_raw, str) else {}
            inner = meta_obj.get(META) if isinstance(meta_obj, dict) else None
            if not isinstance(inner, dict):
                continue
            rid = inner.get('record_id')
            text = inner.get('text')
            if not rid or not text:
                continue
            out.append({
                'recordId': str(rid),
                'scope': str(scope),
                'kind': str(inner.get('kind') or 'repair'),
                'text': str(text),
                'taskIds': list(meta_obj.get(TASKS) or ()),
                'similarity': 1.0,
                'weight': 1.0,
            })
        out.sort(key=lambda item: (item['scope'], item['recordId']))
        return out

    def rollback(self) -> dict[str, Any]:
        """Discard all speculative overlay edits and delete the temporary SQLite copy."""
        discarded = len(self._journal)
        self._journal.clear()
        self._savepoints.clear()
        self.close()
        return {'rolledBack': True, 'discarded': discarded}

    def close(self) -> None:
        with self._lock:
            self._release_connection()
            if not self._closed:
                self._closed = True
                shutil.rmtree(self._tmp_dir)


class KBOverlayHTTPServer:
    """Lightweight localhost HTTP/JSON bridge exposing ``TransactionalKBOverlay`` to ``ts-host``."""

    def __init__(self, overlay: TransactionalKBOverlay, *, host: str = '127.0.0.1', port: int = 0) -> None:
        self.overlay = overlay
        self._lock = overlay._lock
        owner = self

        class _Handler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                return

            def _send(self, code: int, payload: Mapping[str, Any]) -> None:
                body = json.dumps(dict(payload), ensure_ascii=False).encode('utf-8')
                self.send_response(code)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self) -> None:  # noqa: N802
                length = int(self.headers.get('Content-Length', '0') or '0')
                raw = self.rfile.read(length).decode('utf-8') if length > 0 else '{}'
                try:
                    data = json.loads(raw)
                except Exception as exc:
                    self._send(400, {'error': f'invalid JSON: {exc}'})
                    return
                with owner._lock:
                    try:
                        if self.path == '/v1/kb/retrieve':
                            hits = owner.overlay.retrieve(
                                str(data.get('query', '')),
                                scopes=tuple(data.get('scopes') or ('natlang:global',)),
                                exclude_tasks=tuple(data.get('excludeTasks') or ()),
                                top_k=int(data.get('topK', 8)),
                                threshold=float(data.get('threshold', 0.0)),
                            )
                            self._send(200, {'entries': hits, 'digest': owner.overlay.digest})
                        elif self.path == '/v1/kb/curate':
                            res = owner.overlay.curate(
                                action=str(data.get('action', 'ADD_NEW')),
                                scope=str(data['scope']),
                                lesson_text=str(data.get('text', '')),
                                task_ids=tuple(data.get('taskIds') or ()),
                                kind=str(data.get('kind', 'repair')),
                                record_id=data.get('recordId'),
                                target_record_id=data.get('targetRecordId'),
                                site_id=data.get('siteId'),
                                source_group=data.get('sourceGroup'),
                            )
                            self._send(200, res)
                        elif self.path == '/v1/kb/outcome':
                            pairs = [(str(item[0]), str(item[1])) for item in (data.get('entries') or ())]
                            n = owner.overlay.record_outcome(
                                pairs,
                                reward=float(data.get('reward', 0.0)),
                                baseline_reward=float(data.get('baselineReward', 0.0)),
                            )
                            self._send(200, {'updated': n, 'digest': owner.overlay.digest})
                        elif self.path == '/v1/kb/compatibility':
                            self._send(200, owner.overlay.check_writer_compatibility(data.get('expectedWriter')))
                        elif self.path == '/v1/kb/savepoint':
                            self._send(200, owner.overlay.savepoint(data.get('name')))
                        elif self.path == '/v1/kb/rollback-savepoint':
                            self._send(200, owner.overlay.rollback_to_savepoint(str(data.get('savepoint', ''))))
                        elif self.path == '/v1/kb/entries':
                            self._send(200, {'entries': owner.overlay.snapshot_entries(), 'digest': owner.overlay.digest})
                        elif self.path == '/v1/kb/commit':
                            self._send(200, owner.overlay.commit(promote_to_parent=bool(data.get('promoteToParent', True))))
                        elif self.path == '/v1/kb/rollback':
                            self._send(200, owner.overlay.rollback())
                        else:
                            self._send(404, {'error': f'unknown KB route: {self.path}'})
                    except Exception as exc:
                        self._send(400, {'error': str(exc)})
                    finally:
                        owner.overlay._release_connection()

        self._server = ThreadingHTTPServer((host, int(port)), _Handler)
        self.url = f'http://{host}:{self._server.server_address[1]}'
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()
        self.overlay._release_connection()
        self._thread.join(timeout=2.0)


# --------------------------------------------------------------------------- Seesaw KB-RL & Live Writer Bridge

def training_split(value: object) -> str:
    split = str(value or '').strip().lower()
    if split not in {'student_train', 'dev', 'dev_pool', 'dev_fit'}:
        raise ValueError(f'Refusing missing, unknown or hidden/eval split {value!r}. Supply the original training split.')
    return split


def build_live_writer_encoder(
    writer_fn: Callable[[str], tuple[torch.Tensor, torch.Tensor, torch.Tensor]],
    *,
    writer_identity: str,
) -> tuple[EncodeFn, str]:
    """Wrap a live Seesaw neural KB writer into an ``EncodeFn`` + validated provenance identity.

    Ensures finite 1-D FP32 ``(key, mu, log_sigma)`` outputs so every supervisor KB curation
    simultaneously writes Stage-A text and Stage-C variational HKB slots.
    """
    ident = str(writer_identity or '').strip()
    if not ident:
        raise ValueError('writer_identity must be non-empty for live Seesaw writer provenance')

    def _encode(text: str) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        key, mu, log_sigma = writer_fn(str(text or ''))
        k = torch.as_tensor(key, dtype=torch.float32).reshape(-1)
        m = torch.as_tensor(mu, dtype=torch.float32).reshape(-1)
        ls = torch.as_tensor(log_sigma, dtype=torch.float32).reshape(-1)
        if not (torch.isfinite(k).all() and torch.isfinite(m).all() and torch.isfinite(ls).all()):
            raise ValueError(f'Live Seesaw KB writer {ident!r} produced non-finite tensors')
        return k, m, ls

    return _encode, ident


def export_seesaw_kb_rl_rollout(
    *,
    scope: str,
    record_id: str,
    group: str,
    reward: float,
    z_sample: Sequence[float],
    old_log_q: float | None,
    split: str | None = None,
    sample_variational: bool = True,
    query_taps: Sequence[Sequence[float]] | None = None,
    query_text: str | None = None,
    query_key: Sequence[float] | None = None,
    candidate_keys: Sequence[Sequence[float]] | None = None,
    retrieved_indices: Sequence[int] | None = None,
    entry_candidate_idx: int | None = None,
    old_ret_log_p: float | None = None,
    retrieval_temperature: float = 0.25,
    workflow_id: str | None = None,
) -> dict[str, Any]:
    """Format one execution outcome into the exact JSONL contract consumed by ``train_kb_only_rl.py``.

    Fails closed if ``split`` is a hidden validation or confirmation split so ``ctrl_val_pool`` /
    ``confirm`` rollouts can never leak into Seesaw KB-RL or T2 writer updates.
    """
    norm_split = training_split(split)
    if sample_variational and old_log_q is None:
        raise ValueError('Variational training needs the sampled log probability.')
    if not sample_variational and old_ret_log_p is None:
        raise ValueError('Retrieval training needs the sampled retrieval probability.')
    check_scope(scope)
    if not str(record_id or '').strip() or not str(group or '').strip():
        raise ValueError('Seesaw KB-RL rollout requires non-empty record_id and group')
    row: dict[str, Any] = {
        'scope': str(scope),
        'record_id': str(record_id),
        'group': str(group),
        'reward': float(reward),
        'z_sample': [float(x) for x in z_sample],
        'old_log_q': float(old_log_q) if old_log_q is not None else None,
        'sample_variational': sample_variational,
        **({'query_text': query_text} if query_text else {}),
        **({'query_taps': query_taps} if query_taps is not None else {}),
        'split': norm_split,
        'retrieval_temperature': float(retrieval_temperature),
    }
    if workflow_id:
        row['workflow_id'] = str(workflow_id)
    if query_key is not None:
        row['query_key'] = [float(x) for x in query_key]
    if candidate_keys is not None:
        row['candidate_keys'] = [[float(v) for v in k] for k in candidate_keys]
    if retrieved_indices is not None:
        row['retrieved_indices'] = [int(i) for i in retrieved_indices]
    if entry_candidate_idx is not None:
        row['entry_candidate_idx'] = int(entry_candidate_idx)
    if old_ret_log_p is not None:
        row['old_ret_log_p'] = float(old_ret_log_p)
    return row


class SeesawKBRolloutExporter:
    """Append-only JSONL exporter connecting AI-as-Function execution streams to Seesaw ``train_kb_only_rl.py``."""

    def __init__(self, output_path: Path) -> None:
        self.output_path = Path(output_path)
        self._lock = threading.Lock()
        self.exported_count = 0

    def append(self, **kwargs: Any) -> dict[str, Any]:
        row = export_seesaw_kb_rl_rollout(**kwargs)
        with self._lock:
            self.output_path.parent.mkdir(parents=True, exist_ok=True)
            with self.output_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + '\n')
            self.exported_count += 1
        return row
