"""The compiler's scoped experience KB (`plans/NATLANG_COMPILER.md` §7, W4.1): scopes and held admission over
hindsight-kb's store and index.

Storage, the index (exact, HNSW or IVF), task provenance and retrieval are hindsight-kb's (``kb.sqlite.SQLiteKB``,
``kb.provenance``, ``retrieval.Retriever.search_scopes``); this module adds only what the compiler needs on top:

- **Scopes.** ``natlang:global``, ``domain:<name>``, ``pkg:<name>``, ``group:<domain>``, ``repo:<sha>`` and ``fn:<site_id>`` are hindsight-kb record
  scopes (its namespaces). A retrieval over several scopes runs each scope's indexed top-k and mixes them in one
  rescoring.
- **Held admission.** ``HeldAdmission`` resolves the closure training must never take
  (``rl.held_eval.training_exclusion_ids``: held-v3/v4, their reservations and siblings by split and source group) over
  the task rows the records come from. A record of an excluded task, or of a task outside those rows (whose closure
  cannot be checked), is refused; opening a KB audits every stored task the same way, so a held set registered after
  admission closes the KB until its records are removed.
- **Retrieval-time exclusion.** ``exclude_tasks`` (the current task and its siblings) goes to hindsight-kb's provenance
  index and is applied before each scope's top-k, to records and relations alike.

Stage A reads ``retrieve`` (records with their demonstration text, weights and the evidence gate); Stage C reads
``retrieve_unified_slots`` (``z_kb [1, M, Dv]``, ``k_kb [1, M, Dk]``, ``w [1, M]``, ``valid [1, M]``).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import math
import os
import re
from pathlib import Path

import torch
import torch.nn.functional as F

from . import hkb_dependency

hkb_dependency.require()
from hindsight_kb.config import RetrievalConfig  # noqa: E402
from hindsight_kb.kb.base import Record  # noqa: E402
from hindsight_kb.kb.provenance import KIND, STRENGTH, TASKS  # noqa: E402
from hindsight_kb.kb.sqlite import SQLiteKB  # noqa: E402
from hindsight_kb.retrieval import Retriever  # noqa: E402

SCOPE = re.compile(r'natlang:global|(domain|pkg|group|repo|fn):[^\s\x00]+')
KINDS = ('success', 'repair', 'doc', 'guidance')
EVIDENCE_SOURCES = ('postcondition', 'oracle_verified', 'human_correction', 'matched_repair')
VERIFICATION_OUTCOMES = ('passed', 'repaired', 'failed_negative')
META = 'natlang_experience'   # the compiler's own fields inside a hindsight-kb record's metadata


def check_scope(scope: str) -> str:
    if not isinstance(scope, str) or not SCOPE.fullmatch(scope):
        raise ValueError(f'an experience scope is natlang:global, domain:<name>, pkg:<name>, group:<domain>, repo:<sha> or fn:<site_id>, '
                         f'not {scope!r}')
    return scope


def record_key(scope: str, record_id: str) -> int:
    """hindsight-kb's integer record id for a compiler record: a 62-bit hash of (scope, record id)."""
    digest = hashlib.sha256(f'{scope}\x00{record_id}'.encode()).digest()
    return int.from_bytes(digest[:8], 'big') >> 2


@dataclass(frozen=True)
class ExperienceEntry:
    record_id: str
    scope: str
    key: torch.Tensor                  # [D_k]
    value: torch.Tensor                # [D_v] (256-d semantic slot, posterior mean mu)
    text: str                          # Stage A demonstration / repair lesson
    task_ids: tuple[str, ...]
    strength: float = 1.0              # (0, 1]; 0 is not admitted
    kind: str = 'success'              # 'success' | 'repair' | 'doc' | 'guidance'
    compacted_state_id: str | None = None
    log_sigma: torch.Tensor | None = None  # optional [D_v] variational posterior log-std
    slot_index: int | None = None      # optional multi-slot index (0..M-1) when banked per slot
    site_id: str | None = None
    model_identity: str | None = None
    evidence_source: str | None = None
    verification_outcome: str | None = None
    rule_id: str | None = None
    revision: int | None = None
    source_group: str | None = None
    trace_id: str | None = None


@dataclass(frozen=True)
class RetrievedExperience:
    record_id: str
    scope: str
    text: str
    kind: str
    task_ids: tuple[str, ...]
    compacted_state_id: str | None
    similarity: float
    weight: float                      # raw evidence / (null mass + total kept evidence)
    key: torch.Tensor
    value: torch.Tensor
    log_sigma: torch.Tensor | None = None
    injections: int = 0
    ema_lift: float | None = None
    slot_index: int | None = None
    site_id: str | None = None
    model_identity: str | None = None
    evidence_source: str | None = None
    verification_outcome: str | None = None
    rule_id: str | None = None
    revision: int | None = None
    source_group: str | None = None
    trace_id: str | None = None


@dataclass(frozen=True)
class HeldAdmission:
    """The task rows records may come from, and the ids among them training must never take."""
    known: frozenset[str]
    excluded: frozenset[str]
    excluded_source_groups: frozenset[str] = frozenset()

    @classmethod
    def from_rows(cls, rows, held_manifest=None, *, extra=(), repo=None) -> 'HeldAdmission':
        """``rows``: the pool rows (or a JSONL path) the records' tasks are drawn from; the exclusion is
        ``held_eval.training_exclusion_ids(rows, held_manifest, extra=extra, repo=repo)``."""
        from ..rl import held_eval
        if isinstance(rows, (str, Path)):
            rows = list(held_eval.read_jsonl(rows))
        rows = list(rows)
        excluded = held_eval.training_exclusion_ids(rows, held_manifest, extra=extra, repo=repo)
        excluded_groups: set[str] = set()
        seen_paths = set()
        for path in [held_manifest, *[p for _, p in held_eval.held_manifests(repo=repo)], *extra]:
            if path is None:
                continue
            key = os.path.realpath(path) if isinstance(path, (str, Path)) else id(path)
            if key in seen_paths:
                continue
            seen_paths.add(key)
            try:
                excluded_groups |= set(held_eval.held_source_groups(path))
            except Exception:
                pass
        for row in rows:
            if row.get('id') in excluded:
                for g in (row.get('source_groups') or ()):
                    if g:
                        excluded_groups.add(str(g))
                sg = row.get('source_group')
                if sg:
                    excluded_groups.add(str(sg))
        return cls(
            frozenset(row['id'] for row in rows),
            frozenset(excluded),
            frozenset(excluded_groups),
        )

    def check(self, task_ids, *, what='record', source_groups=()) -> None:
        for task in task_ids:
            if task in self.excluded:
                raise ValueError(f'refusing {what}: task {task!r} is held or shares a held split/source group')
            if task not in self.known:
                raise ValueError(f'refusing {what}: task {task!r} is not among the admission rows, so its held '
                                 'closure cannot be checked; build HeldAdmission.from_rows over the rows it comes from')
        for group in source_groups:
            if group and str(group) in self.excluded_source_groups:
                raise ValueError(f'refusing {what}: source_group {group!r} belongs to a held split/source group')


class ScopedExperienceKB:
    """The four experience scopes over one hindsight-kb SQLite KB (``path``), with held admission."""

    def __init__(self, path, *, admission: HeldAdmission, key_dim: int = 128, value_dim: int = 256,
                 index: str = 'exact', readonly: bool = False, **kb_options):
        if not isinstance(admission, HeldAdmission):
            raise TypeError('ScopedExperienceKB needs a HeldAdmission (HeldAdmission.from_rows over the task rows)')
        self.admission = admission
        self.key_dim, self.value_dim = int(key_dim), int(value_dim)
        self.kb = SQLiteKB(path, self.key_dim, self.value_dim, index=index, readonly=readonly, **kb_options)
        self._readonly = bool(readonly)
        try:
            self._audit()
            if not self._readonly:
                self._ensure_outcomes_table()
        except BaseException:
            self.kb.close()
            raise

    def _ensure_outcomes_table(self) -> None:
        self.kb.conn.execute(
            'CREATE TABLE IF NOT EXISTS experience_outcomes ('
            'scope TEXT NOT NULL, record_id TEXT NOT NULL, injections INTEGER NOT NULL, '
            'lift_sum REAL NOT NULL, ema_lift REAL NOT NULL, last_reward REAL NOT NULL, '
            'PRIMARY KEY (scope, record_id))'
        )
        self.kb.conn.execute(
            'CREATE TABLE IF NOT EXISTS experience_drift ('
            'scope TEXT NOT NULL, record_id TEXT NOT NULL, drift_step INTEGER NOT NULL, '
            'reproduced_step INTEGER NOT NULL, drift_norm REAL NOT NULL, '
            'PRIMARY KEY (scope, record_id))'
        )
        self.kb.conn.execute(
            'CREATE TABLE IF NOT EXISTS experience_variational ('
            'scope TEXT NOT NULL, record_id TEXT NOT NULL, log_sigma BLOB NOT NULL, '
            'prior_mu BLOB, prior_log_sigma BLOB, '
            'PRIMARY KEY (scope, record_id))'
        )
        self.kb.conn.execute(
            'CREATE TABLE IF NOT EXISTS experience_views ('
            'scope TEXT NOT NULL, record_id TEXT NOT NULL, view_index INTEGER NOT NULL, '
            'task_id TEXT, text TEXT NOT NULL, lift REAL NOT NULL, '
            'PRIMARY KEY (scope, record_id, view_index))'
        )
        self.kb.conn.execute(
            'CREATE TABLE IF NOT EXISTS experience_rules ('
            'scope TEXT NOT NULL, rule_id TEXT NOT NULL, active_record_id TEXT NOT NULL, '
            'revision INTEGER NOT NULL, model_identity TEXT, site_id TEXT, updated_at TEXT NOT NULL, '
            'PRIMARY KEY (scope, rule_id))'
        )
        self.kb.conn.commit()

    def _audit(self) -> None:
        if not self.kb.conn.execute("SELECT 1 FROM sqlite_master WHERE name='record_tasks'").fetchone():
            if len(self.kb):
                raise ValueError(f'{self.kb.path} has no task provenance index; its records cannot be held-checked')
            return
        stored = [row[0] for row in self.kb.conn.execute('SELECT DISTINCT task_id FROM record_tasks ORDER BY task_id')]
        self.admission.check(stored, what=f'to open {self.kb.path}')

    def __len__(self) -> int:
        return len(self.kb)

    def close(self) -> None:
        self.kb.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def provenance(self) -> dict:
        return {'hindsight_kb': hkb_dependency.provenance(), 'path': str(self.kb.path),
                'database_id': self.kb.database_id, 'generation': self.kb.generation}

    # ---- admission ---------------------------------------------------------------------------------------------------
    def _record(self, entry: ExperienceEntry) -> Record:
        check_scope(entry.scope)
        if entry.kind not in KINDS:
            raise ValueError(f'experience kind is one of {KINDS}, not {entry.kind!r}')
        if entry.evidence_source is not None and entry.evidence_source not in EVIDENCE_SOURCES:
            raise ValueError(f'evidence_source is one of {EVIDENCE_SOURCES}, not {entry.evidence_source!r}')
        if entry.verification_outcome is not None:
            if entry.verification_outcome not in VERIFICATION_OUTCOMES:
                raise ValueError(
                    f'verification_outcome is one of {VERIFICATION_OUTCOMES}, not {entry.verification_outcome!r}'
                )
            if entry.verification_outcome == 'failed_negative':
                raise ValueError(
                    f'refusing record {entry.record_id!r}: failed_negative outcomes cannot be admitted as positive KB support'
                )
        if not 0.0 < float(entry.strength) <= 1.0:
            raise ValueError(f'experience strength is in (0, 1], not {entry.strength!r}')
        if entry.key.shape != (self.key_dim,) or entry.value.shape != (self.value_dim,):
            raise ValueError(f'expected key ({self.key_dim},) and value ({self.value_dim},), '
                             f'got {tuple(entry.key.shape)} and {tuple(entry.value.shape)}')
        tasks = tuple(entry.task_ids)
        source_groups = (entry.source_group,) if entry.source_group else ()
        self.admission.check(tasks, what=f'record {entry.record_id!r}', source_groups=source_groups)
        meta_payload = {
            'record_id': entry.record_id,
            'kind': entry.kind,
            'text': entry.text,
            'compacted_state_id': entry.compacted_state_id,
        }
        if entry.slot_index is not None:
            meta_payload['slot_index'] = int(entry.slot_index)
        if entry.site_id is not None:
            meta_payload['site_id'] = str(entry.site_id)
        if entry.model_identity is not None:
            meta_payload['model_identity'] = str(entry.model_identity)
        if entry.evidence_source is not None:
            meta_payload['evidence_source'] = str(entry.evidence_source)
        if entry.verification_outcome is not None:
            meta_payload['verification_outcome'] = str(entry.verification_outcome)
        if entry.rule_id is not None:
            meta_payload['rule_id'] = str(entry.rule_id)
        if entry.revision is not None:
            meta_payload['revision'] = int(entry.revision)
        if entry.source_group is not None:
            meta_payload['source_group'] = str(entry.source_group)
        if entry.trace_id is not None:
            meta_payload['trace_id'] = str(entry.trace_id)
        metadata = {KIND: 'factual' if entry.kind == 'doc' else 'experience', STRENGTH: float(entry.strength),
                    TASKS: sorted(set(tasks)),
                    META: meta_payload}
        return Record(record_key(entry.scope, entry.record_id), entry.key.detach().float().cpu(),
                      entry.value.detach().float().cpu(), scope=entry.scope, metadata=metadata)

    def _vec_to_blob(self, vec: torch.Tensor) -> bytes:
        v = vec.detach().float().cpu().contiguous()
        if v.shape != (self.value_dim,) or not torch.isfinite(v).all():
            raise ValueError(f'variational vector must be finite shape ({self.value_dim},), got {tuple(v.shape)}')
        return v.numpy().tobytes()

    def _blob_to_vec(self, blob: bytes | None) -> torch.Tensor | None:
        if blob is None:
            return None
        return torch.frombuffer(bytearray(blob), dtype=torch.float32).clone()

    def _has_variational_table(self) -> bool:
        return bool(self.kb.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='experience_variational'"
        ).fetchone())

    def get_entry_variational(self, scope: str, record_id: str) -> dict[str, torch.Tensor | None] | None:
        """Return ``{'log_sigma', 'prior_mu', 'prior_log_sigma'}`` for one entry, or None if deterministic."""
        if not self._has_variational_table():
            return None
        row = self.kb.conn.execute(
            'SELECT log_sigma, prior_mu, prior_log_sigma FROM experience_variational WHERE scope=? AND record_id=?',
            (check_scope(scope), str(record_id)),
        ).fetchone()
        if row is None:
            return None
        return {
            'log_sigma': self._blob_to_vec(row[0]),
            'prior_mu': self._blob_to_vec(row[1]),
            'prior_log_sigma': self._blob_to_vec(row[2]),
        }

    def _has_views_table(self) -> bool:
        return bool(self.kb.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='experience_views'"
        ).fetchone())

    def add_experience_view(
        self,
        scope: str,
        record_id: str,
        text: str,
        *,
        task_id: str | None = None,
        lift: float = 0.0,
        max_views: int = 8,
    ) -> int:
        """Append a distinct evidence view (e.g., positive-lift episode excerpt) to an entry's rolling view buffer.

        Prevents Wake-Sleep M-step catchup from overfitting to one static string by exposing changing real data.
        """
        if self._readonly:
            raise ValueError('cannot add experience views on a readonly ScopedExperienceKB')
        scope = check_scope(scope)
        rid = str(record_id)
        cleaned = str(text or '').strip()
        if not cleaned:
            return 0
        if task_id is not None:
            self.admission.check((str(task_id),), what=f'view for ({scope!r}, {rid!r})')
        existing = self.kb.conn.execute(
            'SELECT view_index, text, lift FROM experience_views WHERE scope=? AND record_id=? ORDER BY view_index ASC',
            (scope, rid),
        ).fetchall()
        for idx, prev_text, prev_lift in existing:
            if prev_text == cleaned:
                if float(lift) > float(prev_lift):
                    self.kb.conn.execute(
                        'UPDATE experience_views SET lift=? WHERE scope=? AND record_id=? AND view_index=?',
                        (float(lift), scope, rid, int(idx)),
                    )
                    self.kb.conn.commit()
                return len(existing)
        next_idx = (max(int(r[0]) for r in existing) + 1) if existing else 0
        self.kb.conn.execute(
            'INSERT INTO experience_views (scope, record_id, view_index, task_id, text, lift) '
            'VALUES (?, ?, ?, ?, ?, ?)',
            (scope, rid, next_idx, None if task_id is None else str(task_id), cleaned, float(lift)),
        )
        # Ring-buffer cap: keep top views by (lift, recency) up to max_views
        cap = max(1, int(max_views))
        rows = self.kb.conn.execute(
            'SELECT view_index, lift FROM experience_views WHERE scope=? AND record_id=? ORDER BY lift DESC, view_index DESC',
            (scope, rid),
        ).fetchall()
        if len(rows) > cap:
            drop_indices = [int(r[0]) for r in rows[cap:]]
            self.kb.conn.executemany(
                'DELETE FROM experience_views WHERE scope=? AND record_id=? AND view_index=?',
                [(scope, rid, i) for i in drop_indices],
            )
        self.kb.conn.commit()
        return min(len(rows), cap)

    def get_experience_views(self, scope: str, record_id: str, *, fallback_text: str = '') -> list[str]:
        """Return all stored changing evidence views for one entry (falling back to ``fallback_text``)."""
        views: list[str] = []
        if self._has_views_table():
            rows = self.kb.conn.execute(
                'SELECT text FROM experience_views WHERE scope=? AND record_id=? ORDER BY lift DESC, view_index DESC',
                (check_scope(scope), str(record_id)),
            ).fetchall()
            views = [str(r[0]) for r in rows if r[0]]
        if not views and fallback_text:
            views = [str(fallback_text)]
        return views

    def add_many(self, entries) -> int:
        """Admit ``entries`` in one transaction (all or none); a strength of 0 is skipped. Returns the number written."""
        kept_entries = [e for e in entries if float(e.strength) > 0.0]
        records = [self._record(e) for e in kept_entries]
        for scope in {r.scope for r in records}:
            mine = [r for r in records if r.scope == scope]
            for old in self.kb.fetch_records([r.id for r in mine], scope=scope):
                new = next(r for r in mine if r.id == old.id)
                if old.metadata.get(META, {}).get('record_id') != new.metadata[META]['record_id']:
                    raise ValueError(f'record id collision in {scope}: {new.metadata[META]["record_id"]!r}')
        if records:
            self.kb.upsert(records)
            var_rows = []
            for entry in kept_entries:
                if entry.log_sigma is not None:
                    ls_blob = self._vec_to_blob(entry.log_sigma)
                    mu_blob = self._vec_to_blob(entry.value)
                    var_rows.append((check_scope(entry.scope), str(entry.record_id), ls_blob, mu_blob, ls_blob))
            if var_rows:
                self.kb.conn.executemany(
                    'INSERT OR REPLACE INTO experience_variational '
                    '(scope, record_id, log_sigma, prior_mu, prior_log_sigma) VALUES (?, ?, ?, ?, ?)',
                    var_rows,
                )
                self.kb.conn.commit()
        return len(records)

    def add(self, entry: ExperienceEntry) -> bool:
        return self.add_many([entry]) == 1

    def _has_rules_table(self) -> bool:
        return bool(self.kb.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='experience_rules'"
        ).fetchone())

    def _delete_record_and_aux(self, scope: str, rid: str) -> None:
        self.kb.delete([record_key(scope, rid)], scope=scope)
        for table in ('experience_outcomes', 'experience_drift', 'experience_variational', 'experience_views'):
            if self.kb.conn.execute(
                "SELECT 1 FROM sqlite_master WHERE name=?", (table,)
            ).fetchone():
                self.kb.conn.execute(
                    f'DELETE FROM {table} WHERE scope=? AND record_id=?',
                    (scope, rid),
                )

    def upsert_rule_or_support(
        self,
        entry: ExperienceEntry,
        *,
        expected_model_identity: str | None = None,
    ) -> dict:
        """Admit a verified support entry or versioned domain rule revision cleanly with strict provenance.

        - Enforces ``HeldAdmission`` (tasks + source_group) and ``expected_model_identity`` before mutating any state.
        - Never admits ``verification_outcome == 'failed_negative'`` as positive KB support (if ``rule_id`` is set with
          a strictly newer revision, retracts/deletes the prior active revision cleanly instead).
        - For versioned rules (``entry.rule_id`` set), a strictly higher ``revision`` deletes the superseded record from
          SQLite so the old rule never returns on query, while stale revisions (``<= active_revision``) are ignored.
        """
        if self._readonly:
            raise ValueError('cannot write verified support or rules on a readonly ScopedExperienceKB')
        scope = check_scope(entry.scope)
        if expected_model_identity is not None and entry.model_identity is not None:
            if str(entry.model_identity) != str(expected_model_identity):
                raise ValueError(
                    f'refusing record {entry.record_id!r}: model_identity {entry.model_identity!r} '
                    f'does not match expected {expected_model_identity!r}'
                )
        if entry.evidence_source is not None and entry.evidence_source not in EVIDENCE_SOURCES:
            raise ValueError(f'evidence_source is one of {EVIDENCE_SOURCES}, not {entry.evidence_source!r}')
        if entry.verification_outcome is not None and entry.verification_outcome not in VERIFICATION_OUTCOMES:
            raise ValueError(
                f'verification_outcome is one of {VERIFICATION_OUTCOMES}, not {entry.verification_outcome!r}'
            )
        source_groups = (entry.source_group,) if entry.source_group else ()
        self.admission.check(tuple(entry.task_ids), what=f'record {entry.record_id!r}', source_groups=source_groups)

        now_iso = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')

        if entry.rule_id is None:
            if entry.verification_outcome == 'failed_negative':
                return {
                    'admitted': False,
                    'retracted': False,
                    'reason': 'failed_negative',
                    'scope': scope,
                    'record_id': entry.record_id,
                    'generation': self.kb.generation,
                }
            admitted = self.add(entry)
            return {
                'admitted': bool(admitted),
                'retracted': False,
                'superseded': False,
                'scope': scope,
                'record_id': entry.record_id,
                'rule_id': None,
                'revision': entry.revision,
                'superseded_record_id': None,
                'generation': self.kb.generation,
            }

        rule_id = str(entry.rule_id).strip()
        if not rule_id:
            raise ValueError('rule_id must be a non-empty string when provided')
        self._ensure_outcomes_table()
        row = self.kb.conn.execute(
            'SELECT active_record_id, revision FROM experience_rules WHERE scope=? AND rule_id=?',
            (scope, rule_id),
        ).fetchone()
        prev_rid = str(row[0]) if row and row[0] else None
        prev_rev = int(row[1]) if row is not None else 0
        next_rev = int(entry.revision) if entry.revision is not None else (prev_rev + 1)
        if row is not None and next_rev <= prev_rev:
            return {
                'admitted': False,
                'retracted': False,
                'superseded': True,
                'scope': scope,
                'record_id': entry.record_id,
                'rule_id': rule_id,
                'revision': next_rev,
                'active_revision': prev_rev,
                'active_record_id': prev_rid,
                'superseded_record_id': None,
                'generation': self.kb.generation,
            }

        if entry.verification_outcome == 'failed_negative':
            if prev_rid:
                self._delete_record_and_aux(scope, prev_rid)
            self.kb.conn.execute(
                'INSERT OR REPLACE INTO experience_rules '
                '(scope, rule_id, active_record_id, revision, model_identity, site_id, updated_at) '
                'VALUES (?, ?, ?, ?, ?, ?, ?)',
                (scope, rule_id, '', next_rev, entry.model_identity, entry.site_id, now_iso),
            )
            self.kb.conn.commit()
            return {
                'admitted': False,
                'retracted': True,
                'superseded': False,
                'scope': scope,
                'record_id': entry.record_id,
                'rule_id': rule_id,
                'revision': next_rev,
                'superseded_record_id': prev_rid,
                'generation': self.kb.generation,
            }

        effective_entry = entry if entry.revision == next_rev else ExperienceEntry(
            record_id=entry.record_id,
            scope=scope,
            key=entry.key,
            value=entry.value,
            text=entry.text,
            task_ids=entry.task_ids,
            strength=entry.strength,
            kind=entry.kind,
            compacted_state_id=entry.compacted_state_id,
            log_sigma=entry.log_sigma,
            slot_index=entry.slot_index,
            site_id=entry.site_id,
            model_identity=entry.model_identity,
            evidence_source=entry.evidence_source,
            verification_outcome=entry.verification_outcome,
            rule_id=rule_id,
            revision=next_rev,
            source_group=entry.source_group,
            trace_id=entry.trace_id,
        )
        # Validate fully before deleting any previous revision so invalid inputs never drop the active rule.
        if float(effective_entry.strength) <= 0.0:
            return {
                'admitted': False,
                'retracted': False,
                'superseded': False,
                'scope': scope,
                'record_id': effective_entry.record_id,
                'rule_id': rule_id,
                'revision': next_rev,
                'superseded_record_id': None,
                'generation': self.kb.generation,
            }
        self._record(effective_entry)
        if prev_rid and prev_rid != effective_entry.record_id:
            self._delete_record_and_aux(scope, prev_rid)
        admitted = self.add(effective_entry)
        self.kb.conn.execute(
            'INSERT OR REPLACE INTO experience_rules '
            '(scope, rule_id, active_record_id, revision, model_identity, site_id, updated_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?)',
            (
                scope,
                rule_id,
                effective_entry.record_id,
                next_rev,
                effective_entry.model_identity,
                effective_entry.site_id,
                now_iso,
            ),
        )
        self.kb.conn.commit()
        return {
            'admitted': bool(admitted),
            'retracted': False,
            'superseded': False,
            'scope': scope,
            'record_id': effective_entry.record_id,
            'rule_id': rule_id,
            'revision': next_rev,
            'superseded_record_id': prev_rid,
            'generation': self.kb.generation,
        }

    def get_active_rule(self, scope: str, rule_id: str) -> RetrievedExperience | None:
        """Return the currently active revision of ``(scope, rule_id)`` if present and not retracted."""
        scope = check_scope(scope)
        if not self._has_rules_table():
            return None
        row = self.kb.conn.execute(
            'SELECT active_record_id FROM experience_rules WHERE scope=? AND rule_id=?',
            (scope, str(rule_id)),
        ).fetchone()
        if not row or not row[0]:
            return None
        rid = str(row[0])
        fetched = self.kb.fetch_records([record_key(scope, rid)], scope=scope)
        if not fetched:
            return None
        rec = fetched[0]
        meta = rec.metadata[META]
        var_info = self.get_entry_variational(rec.scope, meta['record_id'])
        inj, ema_lift = self.get_entry_outcome(rec.scope, meta['record_id'])
        return RetrievedExperience(
            record_id=meta['record_id'],
            scope=rec.scope,
            text=meta['text'],
            kind=meta['kind'],
            task_ids=tuple(rec.metadata.get(TASKS, ())),
            compacted_state_id=meta.get('compacted_state_id'),
            similarity=1.0,
            weight=1.0,
            key=rec.key.detach().float(),
            value=rec.value.detach().float(),
            log_sigma=None if var_info is None else var_info['log_sigma'],
            injections=inj,
            ema_lift=ema_lift,
            slot_index=None if meta.get('slot_index') is None else int(meta['slot_index']),
            site_id=meta.get('site_id'),
            model_identity=meta.get('model_identity'),
            evidence_source=meta.get('evidence_source'),
            verification_outcome=meta.get('verification_outcome'),
            rule_id=meta.get('rule_id'),
            revision=None if meta.get('revision') is None else int(meta['revision']),
            source_group=meta.get('source_group'),
            trace_id=meta.get('trace_id'),
        )

    # ---- retrieval ---------------------------------------------------------------------------------------------------
    @torch.no_grad()
    def _search(self, query_key, *, scopes, exclude_tasks, top_k, threshold, null_mass):
        scopes = tuple(check_scope(s) for s in dict.fromkeys(scopes))
        top_k = int(top_k)
        if query_key.shape != (self.key_dim,):
            raise ValueError(f'expected a query key ({self.key_dim},), got {tuple(query_key.shape)}')
        if not scopes or top_k < 1:
            return None, scopes
        retriever = Retriever(RetrievalConfig(top_k=top_k, threshold=float(threshold), null_mass=float(null_mass),
                                              slots=1))
        evidence = retriever.search_scopes(query_key.detach().float().cpu()[None], self.kb, scopes=scopes,
                                           exclude_tasks=tuple(sorted(set(exclude_tasks))), memory_records=top_k)
        return evidence.records, scopes

    def get_entry_outcome(self, scope: str, record_id: str) -> tuple[int, float | None]:
        """Return ``(injections, ema_lift)`` from ``experience_outcomes``, or ``(0, None)`` if unobserved."""
        if not self.kb.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='experience_outcomes'"
        ).fetchone():
            return 0, None
        row = self.kb.conn.execute(
            'SELECT injections, ema_lift FROM experience_outcomes WHERE scope=? AND record_id=?',
            (check_scope(scope), str(record_id)),
        ).fetchone()
        if row is None:
            return 0, None
        return int(row[0] or 0), float(row[1])

    def retrieve(self, query_key: torch.Tensor, *, scopes, exclude_tasks=(), top_k: int = 16, threshold: float = 0.2,
                 null_mass: float = 0.1, model_identity: str | None = None,
                 strict_model_identity: bool = False,
                 exclude_source_groups=()) -> tuple[list[RetrievedExperience], float]:
        """Stage A: the top-k records of ``scopes`` (tasks in ``exclude_tasks`` removed before selection) by
        hindsight-kb's thresholded evidence, with weights normalized against the null mass, and the evidence gate."""
        excl_groups = {str(g) for g in (exclude_source_groups or ()) if g}
        filtering = (model_identity is not None) or bool(excl_groups)
        search_k = max(int(top_k) * 3, int(top_k) + 8) if filtering else int(top_k)
        records, scopes = self._search(query_key, scopes=scopes, exclude_tasks=exclude_tasks, top_k=search_k,
                                       threshold=threshold, null_mass=null_mass)
        if records is None or not bool(records.valid.any()):
            return [], 0.0
        n = int(records.valid.sum())
        ids = records.ids[:n].tolist()
        raw = records.weights[:n].float()
        found = {}
        for scope in scopes:
            for rec in self.kb.fetch_records(ids, scope=scope):
                found[rec.id] = rec
        kept_indices: list[tuple[int, object]] = []
        for i, rid in enumerate(ids):
            rec = found.get(rid)
            if rec is None:
                continue
            meta = rec.metadata[META]
            if model_identity is not None:
                rec_mid = meta.get('model_identity')
                if strict_model_identity:
                    if rec_mid != model_identity:
                        continue
                elif rec_mid is not None and rec_mid != model_identity:
                    continue
            if excl_groups and meta.get('source_group') in excl_groups:
                continue
            kept_indices.append((i, rec))
            if len(kept_indices) >= int(top_k):
                break
        if not kept_indices:
            return [], 0.0
        kept_raw = torch.tensor([float(raw[i]) for i, _ in kept_indices], dtype=torch.float32)
        total = float(kept_raw.sum())
        denom = float(null_mass) + total
        q = F.normalize(query_key.detach().float().cpu(), dim=-1)
        hits = []
        for idx_pos, (i, rec) in enumerate(kept_indices):
            meta = rec.metadata[META]
            var_info = self.get_entry_variational(rec.scope, meta['record_id'])
            inj, ema_lift = self.get_entry_outcome(rec.scope, meta['record_id'])
            hits.append(RetrievedExperience(
                record_id=meta['record_id'], scope=rec.scope, text=meta['text'], kind=meta['kind'],
                task_ids=tuple(rec.metadata.get(TASKS, ())), compacted_state_id=meta.get('compacted_state_id'),
                similarity=float(q @ F.normalize(rec.key.float(), dim=-1)), weight=float(kept_raw[idx_pos]) / denom,
                key=records.keys[i].detach().float(), value=records.values[i].detach().float(),
                log_sigma=None if var_info is None else var_info['log_sigma'],
                injections=inj, ema_lift=ema_lift,
                slot_index=None if meta.get('slot_index') is None else int(meta['slot_index']),
                site_id=meta.get('site_id'),
                model_identity=meta.get('model_identity'),
                evidence_source=meta.get('evidence_source'),
                verification_outcome=meta.get('verification_outcome'),
                rule_id=meta.get('rule_id'),
                revision=None if meta.get('revision') is None else int(meta['revision']),
                source_group=meta.get('source_group'),
                trace_id=meta.get('trace_id')))
        return hits, total / denom

    def retrieve_unified_slots(self, query_key: torch.Tensor, *, scopes, exclude_tasks=(), max_slots: int = 16,
                               threshold: float = 0.2, null_mass: float = 0.1, device: torch.device | str = 'cpu',
                               normalize: bool = True, model_identity: str | None = None):
        """Stage C: padded ``(z_kb [1, M, Dv], k_kb [1, M, Dk], weights [1, M], valid [1, M])``, M = ``max_slots``.

        Pass ``normalize=False`` when feeding directly into ``CompiledSiteHead._assemble_unified_slots``, which
        applies ``null_mass`` itself (avoiding double null-mass gating)."""
        search_k = max(int(max_slots) * 3, int(max_slots) + 8) if model_identity is not None else int(max_slots)
        records, checked_scopes = self._search(query_key, scopes=scopes, exclude_tasks=exclude_tasks, top_k=search_k,
                                               threshold=threshold, null_mass=null_mass)
        m = int(max_slots)
        z = torch.zeros((1, m, self.value_dim), dtype=torch.float32, device=device)
        k = torch.zeros((1, m, self.key_dim), dtype=torch.float32, device=device)
        w = torch.zeros((1, m), dtype=torch.float32, device=device)
        valid = torch.zeros((1, m), dtype=torch.bool, device=device)
        if records is None or not bool(records.valid.any()):
            return z, k, w, valid
        if model_identity is None:
            raw = records.weights.float() * records.valid
            denom = float(null_mass) + float(raw.sum())
            z[0] = records.values.float().to(device)
            k[0] = records.keys.float().to(device)
            w[0] = ((raw / denom) if normalize else raw).to(device)
            valid[0] = records.valid.to(device)
            return z, k, w, valid
        n = int(records.valid.sum())
        ids = records.ids[:n].tolist()
        found = {}
        for scope in checked_scopes:
            for rec in self.kb.fetch_records(ids, scope=scope):
                found[rec.id] = rec
        kept = []
        for i, int_id in enumerate(ids):
            rec = found.get(int_id)
            if rec is None:
                continue
            rec_mid = (rec.metadata.get(META) or {}).get('model_identity')
            if rec_mid is not None and rec_mid != model_identity:
                continue
            kept.append(i)
            if len(kept) >= m:
                break
        if not kept:
            return z, k, w, valid
        kept_raw = torch.tensor([float(records.weights[i]) for i in kept], dtype=torch.float32)
        denom = float(null_mass) + float(kept_raw.sum())
        for out_i, src_i in enumerate(kept):
            z[0, out_i] = records.values[src_i].float().to(device)
            k[0, out_i] = records.keys[src_i].float().to(device)
            w[0, out_i] = ((kept_raw[out_i] / denom) if normalize else kept_raw[out_i]).to(device)
            valid[0, out_i] = True
        return z, k, w, valid

    def retrieve_variational_slots(
        self,
        query_key: torch.Tensor,
        *,
        scopes,
        exclude_tasks=(),
        max_slots: int = 16,
        threshold: float = 0.2,
        null_mass: float = 0.1,
        device: torch.device | str = 'cpu',
        normalize: bool = False,
        default_log_sigma: float = -1.4,
        return_meta: bool = False,
        model_identity: str | None = None,
    ):
        """Variational Stage C retrieval: returns ``(mu_kb, k_kb, w_kb, valid, log_sigma_kb)``
        (or 6-tuple with ``slot_meta`` list of ``{'scope', 'record_id'}`` dicts when ``return_meta=True``).

        Entries with stored variational posteriors supply their learned ``log_sigma`` for precision gating and RL
        sampling; deterministic legacy entries fall back cleanly to ``default_log_sigma``."""
        search_k = max(int(max_slots) * 3, int(max_slots) + 8) if model_identity is not None else int(max_slots)
        records, checked_scopes = self._search(
            query_key, scopes=scopes, exclude_tasks=exclude_tasks, top_k=search_k,
            threshold=threshold, null_mass=null_mass,
        )
        m = int(max_slots)
        z = torch.zeros((1, m, self.value_dim), dtype=torch.float32, device=device)
        k = torch.zeros((1, m, self.key_dim), dtype=torch.float32, device=device)
        w = torch.zeros((1, m), dtype=torch.float32, device=device)
        valid = torch.zeros((1, m), dtype=torch.bool, device=device)
        ls = torch.full((1, m, self.value_dim), float(default_log_sigma), dtype=torch.float32, device=device)
        slot_meta: list[dict[str, str]] = []
        if records is None or not bool(records.valid.any()):
            return (z, k, w, valid, ls, slot_meta) if return_meta else (z, k, w, valid, ls)
        has_var = self._has_variational_table()
        if model_identity is None:
            raw = records.weights.float() * records.valid
            denom = float(null_mass) + float(raw.sum())
            z[0] = records.values.float().to(device)
            k[0] = records.keys.float().to(device)
            w[0] = ((raw / denom) if normalize else raw).to(device)
            valid[0] = records.valid.to(device)
            if has_var or return_meta:
                n = int(records.valid.sum())
                ids = records.ids[:n].tolist()
                found = {}
                for scope in checked_scopes:
                    for rec in self.kb.fetch_records(ids, scope=scope):
                        found[rec.id] = rec
                for i, int_id in enumerate(ids):
                    rec = found.get(int_id)
                    if rec is None:
                        slot_meta.append({'scope': '', 'record_id': ''})
                        continue
                    meta = rec.metadata.get(META) or {}
                    rid = meta.get('record_id')
                    slot_meta.append({'scope': rec.scope, 'record_id': '' if rid is None else str(rid)})
                    if rid is None or not has_var:
                        continue
                    var_info = self.get_entry_variational(rec.scope, rid)
                    if var_info is not None and var_info['log_sigma'] is not None:
                        ls[0, i] = var_info['log_sigma'].to(device=device, dtype=torch.float32)
            return (z, k, w, valid, ls, slot_meta) if return_meta else (z, k, w, valid, ls)

        n = int(records.valid.sum())
        ids = records.ids[:n].tolist()
        found = {}
        for scope in checked_scopes:
            for rec in self.kb.fetch_records(ids, scope=scope):
                found[rec.id] = rec
        kept: list[tuple[int, object]] = []
        for i, int_id in enumerate(ids):
            rec = found.get(int_id)
            if rec is None:
                continue
            meta = rec.metadata.get(META) or {}
            rec_mid = meta.get('model_identity')
            if rec_mid is not None and rec_mid != model_identity:
                continue
            kept.append((i, rec))
            if len(kept) >= m:
                break
        if not kept:
            return (z, k, w, valid, ls, slot_meta) if return_meta else (z, k, w, valid, ls)
        kept_raw = torch.tensor([float(records.weights[i]) for i, _ in kept], dtype=torch.float32)
        denom = float(null_mass) + float(kept_raw.sum())
        for out_i, (src_i, rec) in enumerate(kept):
            z[0, out_i] = records.values[src_i].float().to(device)
            k[0, out_i] = records.keys[src_i].float().to(device)
            w[0, out_i] = ((kept_raw[out_i] / denom) if normalize else kept_raw[out_i]).to(device)
            valid[0, out_i] = True
            meta = rec.metadata.get(META) or {}
            rid = meta.get('record_id')
            slot_meta.append({'scope': rec.scope, 'record_id': '' if rid is None else str(rid)})
            if rid is not None and has_var:
                var_info = self.get_entry_variational(rec.scope, rid)
                if var_info is not None and var_info['log_sigma'] is not None:
                    ls[0, out_i] = var_info['log_sigma'].to(device=device, dtype=torch.float32)
        return (z, k, w, valid, ls, slot_meta) if return_meta else (z, k, w, valid, ls)

    # ---- Stage-B Neuralese payloads & outcome-driven credit assignment ----------------------------------------------
    def retrieve_neuralese_payloads(
        self,
        query_key: torch.Tensor,
        *,
        scopes,
        exclude_tasks=(),
        top_k: int = 8,
        threshold: float = 0.2,
        null_mass: float = 0.1,
    ) -> dict:
        """Stage A/B retrieval returning Neuralese ``compacted_state_id`` blocks (served today on all 4 engines)
        plus concise text fallbacks and ``used`` ``(scope, record_id)`` pairs for ``record_outcomes``."""
        hits, gate = self.retrieve(
            query_key, scopes=scopes, exclude_tasks=exclude_tasks,
            top_k=top_k, threshold=threshold, null_mass=null_mass,
        )
        blocks = []
        text_fallbacks = []
        used = []
        for hit in hits:
            used.append((hit.scope, hit.record_id))
            item = {
                'record_id': hit.record_id,
                'scope': hit.scope,
                'kind': hit.kind,
                'weight': round(float(hit.weight), 6),
                'similarity': round(float(hit.similarity), 6),
            }
            if hit.compacted_state_id:
                blocks.append({**item, 'compacted_state_id': hit.compacted_state_id})
            else:
                text_fallbacks.append({**item, 'text': hit.text})
        return {'gate': round(float(gate), 6), 'blocks': blocks, 'text_fallbacks': text_fallbacks, 'used': used}

    def record_outcomes(
        self,
        used: list[tuple[str, str]],
        *,
        reward: float,
        baseline_reward: float,
        lr: float = 0.25,
        ema_alpha: float = 0.2,
        min_strength: float = 0.05,
    ) -> dict[str, dict[str, float]]:
        """Counterfactual outcome credit assignment: update EMA lift and live record ``strength`` in SQLite.

        Positive counterfactual lift (``reward > baseline_reward``) increases the record's retrieval strength (up to
        1.0); zero or negative lift decays it toward ``min_strength`` so weak records naturally drop out of top-k
        selection and become candidates for ``prune_weak``.
        """
        if self._readonly:
            raise ValueError('cannot record outcomes on a readonly ScopedExperienceKB')
        if not used:
            return {}
        lift = float(reward) - float(baseline_reward)
        updates: list[Record] = []
        summary: dict[str, dict[str, float]] = {}
        seen: set[tuple[str, str]] = set()
        for scope, rid in used:
            key_pair = (check_scope(scope), str(rid))
            if key_pair in seen:
                continue
            seen.add(key_pair)
            int_id = record_key(*key_pair)
            fetched = self.kb.fetch_records([int_id], scope=key_pair[0])
            if not fetched:
                continue
            rec = fetched[0]
            meta = dict(rec.metadata)
            old_strength = float(meta.get(STRENGTH, 1.0))
            new_strength = min(1.0, max(float(min_strength), old_strength * math.exp(float(lr) * lift)))
            meta[STRENGTH] = new_strength
            updates.append(Record(rec.id, rec.key, rec.value, scope=rec.scope, metadata=meta))
            row = self.kb.conn.execute(
                'SELECT injections, lift_sum, ema_lift FROM experience_outcomes WHERE scope=? AND record_id=?',
                key_pair,
            ).fetchone()
            if row is None:
                inj, lift_sum, ema_lift = 1, lift, lift
            else:
                inj = int(row[0]) + 1
                lift_sum = float(row[1]) + lift
                ema_lift = (1.0 - float(ema_alpha)) * float(row[2]) + float(ema_alpha) * lift
            self.kb.conn.execute(
                'INSERT OR REPLACE INTO experience_outcomes '
                '(scope, record_id, injections, lift_sum, ema_lift, last_reward) VALUES (?, ?, ?, ?, ?, ?)',
                (key_pair[0], key_pair[1], inj, lift_sum, ema_lift, float(reward)),
            )
            summary[f'{key_pair[0]}:{key_pair[1]}'] = {
                'injections': float(inj),
                'ema_lift': round(ema_lift, 6),
                'old_strength': round(old_strength, 6),
                'new_strength': round(new_strength, 6),
            }
        self.kb.conn.commit()
        if updates:
            self.kb.upsert(updates)
        return summary

    def outcome_stats(self, scope: str | None = None) -> list[dict]:
        """Tracked outcome credit-assignment statistics for admitted records."""
        if not self.kb.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='experience_outcomes'"
        ).fetchone():
            return []
        if scope is not None:
            check_scope(scope)
            rows = self.kb.conn.execute(
                'SELECT scope, record_id, injections, lift_sum, ema_lift, last_reward '
                'FROM experience_outcomes WHERE scope=? ORDER BY ema_lift DESC',
                (scope,),
            ).fetchall()
        else:
            rows = self.kb.conn.execute(
                'SELECT scope, record_id, injections, lift_sum, ema_lift, last_reward '
                'FROM experience_outcomes ORDER BY ema_lift DESC'
            ).fetchall()
        return [
            {
                'scope': r[0],
                'record_id': r[1],
                'injections': int(r[2]),
                'mean_lift': float(r[3]) / max(1, int(r[2])),
                'ema_lift': float(r[4]),
                'last_reward': float(r[5]),
            }
            for r in rows
        ]

    def prune_weak(self, *, min_injections: int = 5, min_ema_lift: float = 0.0) -> list[tuple[str, str]]:
        """Remove records with at least ``min_injections`` observations whose ``ema_lift < min_ema_lift``."""
        if self._readonly:
            raise ValueError('cannot prune a readonly ScopedExperienceKB')
        rows = self.kb.conn.execute(
            'SELECT scope, record_id FROM experience_outcomes WHERE injections >= ? AND ema_lift < ?',
            (int(min_injections), float(min_ema_lift)),
        ).fetchall()
        if not rows:
            return []
        by_scope: dict[str, list[int]] = {}
        removed: list[tuple[str, str]] = []
        for scope, rid in rows:
            by_scope.setdefault(scope, []).append(record_key(scope, rid))
            removed.append((scope, rid))
        for scope, ids in by_scope.items():
            self.kb.delete(ids, scope=scope)
        self.kb.conn.executemany(
            'DELETE FROM experience_outcomes WHERE scope=? AND record_id=?',
            removed,
        )
        self.kb.conn.executemany(
            'DELETE FROM experience_drift WHERE scope=? AND record_id=?',
            removed,
        )
        if self._has_variational_table():
            self.kb.conn.executemany(
                'DELETE FROM experience_variational WHERE scope=? AND record_id=?',
                removed,
            )
        if self._has_views_table():
            self.kb.conn.executemany(
                'DELETE FROM experience_views WHERE scope=? AND record_id=?',
                removed,
            )
        self.kb.conn.commit()
        return removed

    # ---- Direct KB entry payload updates & drift tracking (EM reproduction targets) ---------------------------------
    def update_entry_payload(
        self,
        scope: str,
        record_id: str,
        *,
        new_value: torch.Tensor | None = None,
        new_key: torch.Tensor | None = None,
        new_log_sigma: torch.Tensor | None = None,
        new_text: str | None = None,
        new_compacted_state_id: str | None = None,
        add_task_ids: tuple[str, ...] | list[str] = (),
        default_prior_log_sigma: float = -1.4,
        mark_drifted: bool = True,
    ) -> dict[str, float]:
        """Update an admitted KB entry's on-disk value/key/log_sigma/Neuralese state and record its drift.

        When ``add_task_ids`` is non-empty (e.g. Librarian ``MERGE`` / ``REPLACE`` incorporating a new task), checks
        ``self.admission.check`` BEFORE mutating any state and unions ``add_task_ids`` into the record's ``TASKS``
        provenance metadata so future ``exclude_tasks`` queries properly exclude the updated record."""
        if self._readonly:
            raise ValueError('cannot update entry payload on a readonly ScopedExperienceKB')
        scope = check_scope(scope)
        rid = str(record_id)
        extra_tasks = tuple(str(t) for t in add_task_ids if str(t))
        if extra_tasks:
            self.admission.check(extra_tasks, what='record update')
        int_id = record_key(scope, rid)
        fetched = self.kb.fetch_records([int_id], scope=scope)
        if not fetched:
            raise KeyError(f'record ({scope!r}, {rid!r}) not found')
        rec = fetched[0]
        old_val = rec.value.detach().float().cpu()
        old_key = rec.key.detach().float().cpu()
        val = old_val if new_value is None else new_value.detach().float().cpu()
        key = old_key if new_key is None else F.normalize(new_key.detach().float().cpu(), dim=-1)
        if val.shape != (self.value_dim,) or not torch.isfinite(val).all():
            raise ValueError(f'new_value must be finite shape ({self.value_dim},), got {tuple(val.shape)}')
        if key.shape != (self.key_dim,) or not torch.isfinite(key).all():
            raise ValueError(f'new_key must be finite shape ({self.key_dim},), got {tuple(key.shape)}')
        meta = dict(rec.metadata)
        if extra_tasks:
            existing_tasks = [str(t) for t in (meta.get(TASKS) or ())]
            meta[TASKS] = sorted(set(existing_tasks) | set(extra_tasks))
        if new_compacted_state_id is not None or new_text is not None:
            inner = dict(meta.get(META) or {})
            if new_compacted_state_id is not None:
                inner['compacted_state_id'] = new_compacted_state_id
            if new_text is not None:
                inner['text'] = str(new_text)
            meta[META] = inner
        self.kb.upsert([Record(rec.id, key, val, scope=rec.scope, metadata=meta)])
        ls_drift = 0.0
        if new_log_sigma is not None:
            existing_var = self.get_entry_variational(scope, rid)
            ls_blob = self._vec_to_blob(new_log_sigma)
            if existing_var is not None and existing_var['log_sigma'] is not None:
                ls_drift = float(torch.linalg.vector_norm(
                    new_log_sigma.detach().float().cpu() - existing_var['log_sigma']
                ).item())
                prior_mu_blob = None if existing_var['prior_mu'] is None else self._vec_to_blob(existing_var['prior_mu'])
                prior_ls_blob = None if existing_var['prior_log_sigma'] is None else self._vec_to_blob(existing_var['prior_log_sigma'])
            else:
                prior_mu_blob = self._vec_to_blob(old_val)
                prior_ls_blob = self._vec_to_blob(torch.full_like(old_val, float(default_prior_log_sigma)))
            self.kb.conn.execute(
                'INSERT OR REPLACE INTO experience_variational '
                '(scope, record_id, log_sigma, prior_mu, prior_log_sigma) VALUES (?, ?, ?, ?, ?)',
                (scope, rid, ls_blob, prior_mu_blob, prior_ls_blob),
            )
        drift_norm = float(
            torch.linalg.vector_norm(val - old_val).item()
            + torch.linalg.vector_norm(key - old_key).item()
            + ls_drift
        )
        row = self.kb.conn.execute(
            'SELECT drift_step, reproduced_step FROM experience_drift WHERE scope=? AND record_id=?',
            (scope, rid),
        ).fetchone()
        prev_drift = 0 if row is None else int(row[0])
        prev_repro = 0 if row is None else int(row[1])
        next_drift = prev_drift + (1 if mark_drifted else 0)
        self.kb.conn.execute(
            'INSERT OR REPLACE INTO experience_drift '
            '(scope, record_id, drift_step, reproduced_step, drift_norm) VALUES (?, ?, ?, ?, ?)',
            (scope, rid, next_drift, prev_repro, drift_norm),
        )
        self.kb.conn.commit()
        return {'drift_step': float(next_drift), 'reproduced_step': float(prev_repro), 'drift_norm': drift_norm}

    def iter_drifted_entries(self, *, scope: str | None = None, only_unreproduced: bool = True) -> list[dict]:
        """Return KB entries whose learned encodings drifted past the encoder's last reproduction pass."""
        if not self.kb.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='experience_drift'"
        ).fetchone():
            return []
        where = ['drift_step > reproduced_step'] if only_unreproduced else ['drift_step > 0']
        params: list = []
        if scope is not None:
            where.append('scope = ?')
            params.append(check_scope(scope))
        rows = self.kb.conn.execute(
            f'SELECT scope, record_id, drift_step, reproduced_step, drift_norm '
            f'FROM experience_drift WHERE {" AND ".join(where)} ORDER BY drift_step DESC, drift_norm DESC',
            tuple(params),
        ).fetchall()
        out: list[dict] = []
        for sc, rid, d_step, r_step, d_norm in rows:
            fetched = self.kb.fetch_records([record_key(sc, rid)], scope=sc)
            if not fetched:
                continue
            rec = fetched[0]
            meta = rec.metadata.get(META) or {}
            var_info = self.get_entry_variational(sc, rid)
            base_text = meta.get('text', '')
            out.append({
                'scope': sc,
                'record_id': rid,
                'text': base_text,
                'views': self.get_experience_views(sc, rid, fallback_text=base_text),
                'kind': meta.get('kind', 'success'),
                'strength': float(rec.metadata.get(STRENGTH, 1.0)),
                'key': rec.key.detach().float().cpu(),
                'value': rec.value.detach().float().cpu(),
                'log_sigma': None if var_info is None else var_info['log_sigma'],
                'compacted_state_id': meta.get('compacted_state_id'),
                'drift_step': int(d_step),
                'reproduced_step': int(r_step),
                'drift_norm': float(d_norm),
            })
        return out

    def iter_replay_entries(self, *, limit: int = 16, scope: str | None = None) -> list[dict]:
        """Return previously converged entries (``reproduced_step >= drift_step > 0``) for M-step replay."""
        if not self.kb.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='experience_drift'"
        ).fetchone():
            return []
        where = ['drift_step > 0', 'reproduced_step >= drift_step']
        params: list = []
        if scope is not None:
            where.append('scope = ?')
            params.append(check_scope(scope))
        params.append(max(1, int(limit)))
        rows = self.kb.conn.execute(
            f'SELECT scope, record_id, drift_step, reproduced_step, drift_norm '
            f'FROM experience_drift WHERE {" AND ".join(where)} ORDER BY reproduced_step DESC LIMIT ?',
            tuple(params),
        ).fetchall()
        out: list[dict] = []
        for sc, rid, d_step, r_step, d_norm in rows:
            fetched = self.kb.fetch_records([record_key(sc, rid)], scope=sc)
            if not fetched:
                continue
            rec = fetched[0]
            meta = rec.metadata.get(META) or {}
            var_info = self.get_entry_variational(sc, rid)
            base_text = meta.get('text', '')
            out.append({
                'scope': sc,
                'record_id': rid,
                'text': base_text,
                'views': self.get_experience_views(sc, rid, fallback_text=base_text),
                'kind': meta.get('kind', 'success'),
                'strength': float(rec.metadata.get(STRENGTH, 1.0)),
                'key': rec.key.detach().float().cpu(),
                'value': rec.value.detach().float().cpu(),
                'log_sigma': None if var_info is None else var_info['log_sigma'],
                'compacted_state_id': meta.get('compacted_state_id'),
                'drift_step': int(d_step),
                'reproduced_step': int(r_step),
                'drift_norm': float(d_norm),
                'is_replay': True,
            })
        return out

    def mark_reproduced(self, pairs: list[tuple[str, str]]) -> int:
        """Advance ``reproduced_step = drift_step`` after the hindsight encoder reproduces drifted entries."""
        if self._readonly:
            raise ValueError('cannot mark reproduced on a readonly ScopedExperienceKB')
        updated = 0
        for scope, rid in pairs:
            cur = self.kb.conn.execute(
                'UPDATE experience_drift SET reproduced_step = drift_step WHERE scope=? AND record_id=?',
                (check_scope(scope), str(rid)),
            )
            updated += int(cur.rowcount or 0)
        self.kb.conn.commit()
        return updated


_SEED_KB_BOILERPLATE_PREFIXES = (
    'You are executing a Natlang function call.',
    'You are inside this call:',
    'Instructions:',
)
_SEED_KB_BOILERPLATE_STOPS = (
    '\n\nIn eval you can use',
    '\n\nEval also has',
)


def strip_seed_kb_query_boilerplate(text: str) -> str:
    """Strip Natlang call-wrapper boilerplate from query text before encoding against ``SeedKnowledgeBase``.

    Without stripping ``You are inside this call:`` / ``Instructions:`` / eval-footer boilerplate, distinct
    functions share a high-salience prefix and collapse onto ~22 boilerplate hubs in the 1M-record IVF index.
    """
    raw = str(text or '').strip()
    if not raw:
        return ''
    s = raw
    for stop in _SEED_KB_BOILERPLATE_STOPS:
        idx = s.find(stop)
        if idx > 0:
            s = s[:idx].rstrip()
    lines = []
    for line in s.splitlines():
        cur = line.strip()
        lower = cur.lower()
        for pref in _SEED_KB_BOILERPLATE_PREFIXES:
            if lower.startswith(pref.lower()):
                cur = cur[len(pref):].strip()
                lower = cur.lower()
        if cur:
            lines.append(cur)
    cleaned = '\n'.join(lines).strip()
    return cleaned if cleaned else raw


def seed_kb_sigma_from_support(
    support: float,
    *,
    prior_sigma: float = 0.25,
    support_scale: float = 2.0,
    max_effective_support: float = 16.0,
    hub_support_threshold: float = 64.0,
    hub_idf_weight: float = 1.0,
) -> float:
    """Support-to-sigma mapping for ``SeedKnowledgeBase`` preventing boilerplate hub precision inversion.

    - Moderate consolidation (``support`` in ``[1, max_effective_support]``) gently tightens ``sigma`` via mild
      log-bounded confidence ``1 / sqrt(1 + log1p(min(support, max_effective_support)) / support_scale)``.
    - Extreme-support hubs (``support > hub_support_threshold``, e.g. ``support=39,208`` generic boilerplate) get an
      IDF-style sigma inflation so they never dominate specific episodic memories (``support=1``).
    - Opt-out: pass ``max_effective_support=0.0, hub_support_threshold=0.0`` for legacy unbounded ``1/sqrt(1+sup/scale)``.
    """
    sup = max(0.0, float(support))
    scale = max(1e-3, float(support_scale))
    prior = max(1e-6, float(prior_sigma))
    if float(max_effective_support) > 0.0:
        sup_eff = min(sup, float(max_effective_support))
        sigma = prior / math.sqrt(1.0 + math.log1p(sup_eff) / scale)
    else:
        sigma = prior / math.sqrt(1.0 + sup / scale)
    if float(hub_support_threshold) > 0.0 and float(hub_idf_weight) > 0.0 and sup > float(hub_support_threshold):
        hub_ratio = (sup - float(hub_support_threshold)) / max(1.0, float(hub_support_threshold))
        sigma = sigma * math.sqrt(1.0 + float(hub_idf_weight) * math.log1p(hub_ratio))
    return sigma


class SeedKnowledgeBase:
    """Read-only wrapper over a pre-embedded ``000000002`` Hindsight-KB SQLite database (e.g., the 7.57 GB,
    1,020,503-record spatial ``knowledge.sqlite``).

    Queries its pre-built IVF/exact index in ``000000002``'s 128-d key space and returns pre-embedded 256-d value
    vectors with capped, hub-penalized empirical Bayesian uncertainty (``seed_kb_sigma_from_support``).
    """

    def __init__(
        self,
        path: str | Path,
        *,
        scopes: tuple[str, ...] = ('agentic',),
        key_dim: int = 128,
        value_dim: int = 256,
        index: str = 'ivf',
        immutable: bool = False,
    ):
        self.path = Path(path)
        self.scopes = tuple(str(s) for s in scopes)
        self.key_dim = int(key_dim)
        self.value_dim = int(value_dim)
        self.kb = SQLiteKB(self.path, self.key_dim, self.value_dim, index=index, readonly=True, immutable=immutable)

    def close(self) -> None:
        self.kb.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    @torch.no_grad()
    def retrieve_variational_slots(
        self,
        query_key: torch.Tensor,
        *,
        scopes: tuple[str, ...] | None = None,
        exclude_tasks: tuple[str, ...] = (),
        max_slots: int = 4,
        threshold: float = 0.0,
        null_mass: float = 0.1,
        device: torch.device | str = 'cpu',
        prior_sigma: float = 0.25,
        support_scale: float = 2.0,
        max_effective_support: float = 16.0,
        hub_support_threshold: float = 64.0,
        hub_idf_weight: float = 1.0,
        rms_normalize: bool = True,
        return_ids: bool = False,
    ):
        """Return ``(z_kb [1, M, Dv], k_kb [1, M, Dk], w_kb [1, M], valid [1, M], log_sigma_kb [1, M, Dv])``
        (or 6-tuple with ``record_ids: list[int]`` when ``return_ids=True``).

        By default (``rms_normalize=True``), scales pre-embedded ``000000002`` values (L2 norm ~47) to unit RMS so
        they match the isotropic ``N(0, I)`` variational bottleneck scale."""
        from .variational_kb import clamp_log_sigma, rms_normalize_slots
        use_scopes = self.scopes if scopes is None else tuple(str(s) for s in scopes)
        m = int(max_slots)
        z = torch.zeros((1, m, self.value_dim), dtype=torch.float32, device=device)
        k = torch.zeros((1, m, self.key_dim), dtype=torch.float32, device=device)
        w = torch.zeros((1, m), dtype=torch.float32, device=device)
        valid = torch.zeros((1, m), dtype=torch.bool, device=device)
        ls = torch.full((1, m, self.value_dim), math.log(max(1e-6, float(prior_sigma))), dtype=torch.float32, device=device)
        if not use_scopes or m < 1:
            return (z, k, w, valid, ls, []) if return_ids else (z, k, w, valid, ls)
        q = F.normalize(query_key.detach().float().cpu().reshape(-1, self.key_dim)[:1], dim=-1)
        retriever = Retriever(RetrievalConfig(top_k=m, threshold=float(threshold), null_mass=float(null_mass), slots=1))
        ev = retriever.search_scopes(
            q, self.kb, scopes=use_scopes, exclude_tasks=tuple(sorted(set(exclude_tasks))), memory_records=m,
        )
        records = ev.records
        if records is None or not bool(records.valid.any()):
            return (z, k, w, valid, ls, []) if return_ids else (z, k, w, valid, ls)
        n = int(records.valid.sum())
        vals = records.values.float().to(device)
        if rms_normalize:
            vals = torch.where(records.valid.to(device).unsqueeze(-1), rms_normalize_slots(vals), torch.zeros_like(vals))
        z[0] = vals
        k[0] = records.keys.float().to(device)
        w[0] = (records.weights.float() * records.valid).to(device)
        valid[0] = records.valid.to(device)
        # Empirical Bayesian log_sigma from consolidation support count in SQLite (capped + IDF hub penalty)
        ids = records.ids[:n].tolist()
        placeholders = ','.join('?' for _ in ids)
        sup_map: dict[int, float] = {}
        if placeholders:
            rows = self.kb.conn.execute(
                f'SELECT id, support FROM records WHERE id IN ({placeholders})',
                tuple(ids),
            ).fetchall()
            sup_map = {int(r[0]): max(0.0, float(r[1] or 0.0)) for r in rows}
        for i, rid in enumerate(ids):
            sup = sup_map.get(int(rid), 0.0)
            sigma = seed_kb_sigma_from_support(
                sup,
                prior_sigma=prior_sigma,
                support_scale=support_scale,
                max_effective_support=max_effective_support,
                hub_support_threshold=hub_support_threshold,
                hub_idf_weight=hub_idf_weight,
            )
            ls[0, i] = clamp_log_sigma(torch.full((self.value_dim,), math.log(max(1e-6, sigma)), device=device))
        return (z, k, w, valid, ls, [int(rid) for rid in ids]) if return_ids else (z, k, w, valid, ls)
