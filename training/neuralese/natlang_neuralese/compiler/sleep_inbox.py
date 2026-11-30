"""Dual Learning Chunks & Clustered Sleep Inbox for Continual Variational KB Adaptation.

Implements Phase-2B / Phase-3 continual Wake-Sleep consolidation without external dataset family labels and without
recomputing multi-episode source trajectories during Sleep:

1. **Hot-KV End-of-Episode Dual Learning Chunk (`DualLearningChunk`):**
   At the end of an episode — while the full trajectory KV cache is still hot in memory — a single reflection turn
   emits two structured fields:
     - ``cluster_cue``: canonical domain/API/symptom/trigger signature describing *when* the lesson applies.
       Projected into ``000000002``'s 128-d key space (``cluster_key``) via ``NativeQueryProjector`` so runtime
       Sleep clustering works without any external family labels.
     - ``learning_payload``: concise, reusable structured lesson (*pattern, pitfall/root cause, invariant*) projected
       into ``000000002``'s 256-d variational value space ``(mu, log_sigma)`` via ``NativeExperienceProjector``
       (plus optional ``.nzs`` compacted Neuralese state id).

2. **Contrastive Warmup Primitives:**
   - ``format_reflection_prompt(episode_summary, teacher_fix=...)`` supports both contrastive teacher-vs-student
     post-mortem SFT (showing the student's failed trajectory beside the verified teacher fix) and runtime free
     generation (``teacher_fix=None``).
   - ``cluster_key_alignment_loss`` aligns emitted ``cluster_cue`` keys across sibling tasks and future task queries
     in ``000000002``'s 128-d key space via symmetric InfoNCE.

3. **Clustered Sleep Inbox (`SleepInbox`):**
   - Stores emitted ``DualLearningChunk`` objects durably in SQLite (no raw source trajectories needed during Sleep).
   - Groups pending chunks into tight topic clusters of ``3-8`` chunks purely by cosine similarity on their emitted
     128-d ``cluster_key``.
   - Consolidates each cluster through ``NatlangLibrarian`` against ``ScopedExperienceKB`` (top-K retrieval ->
     ``SKIP / ADD_NEW / MERGE / REPLACE`` with closed-form Bayesian Gaussian fusion and rolling ``experience_views``).
"""
from __future__ import annotations

import hashlib
import re
import sqlite3
import time
from dataclasses import dataclass
from pathlib import Path

import torch
import torch.nn.functional as F

from .librarian import NatlangLibrarian

_CUE_RE = re.compile(r'(?im)^\s*CLUSTER_CUE\s*:\s*(.+?)\s*$')
_PAYLOAD_RE = re.compile(r'(?is)LEARNING_PAYLOAD\s*:\s*(.+)$')


@dataclass(frozen=True)
class DualLearningChunk:
    """One end-of-episode learning chunk emitted while the episode KV cache is hot."""
    chunk_id: str
    task_id: str
    scope: str
    cluster_cue: str
    learning_payload: str
    cluster_key: torch.Tensor                  # [key_dim] L2-normalized key in 000000002 space
    mu: torch.Tensor | None = None             # optional [value_dim] variational posterior mean
    log_sigma: torch.Tensor | None = None      # optional [value_dim] variational posterior log-std
    compacted_state_id: str | None = None      # optional .nzs Neuralese block id
    reward: float = 0.0
    kind: str = 'repair'                       # 'success' | 'repair' | 'guidance'
    created_at: float = 0.0


def format_reflection_prompt(
    episode_summary: str,
    *,
    teacher_fix: str | None = None,
    execution_feedback: str | None = None,
) -> str:
    """Build the single hot-KV end-of-episode reflection prompt.

    During Phase-1b contrastive warmup, pass ``teacher_fix`` (the verified teacher solution alongside the student's
    failed attempt) so the student learns to diagnose *where* it went wrong and emit a clean reusable invariant.
    During live runtime continual learning, omit ``teacher_fix`` (using only the trajectory + execution feedback).
    """
    lines = [
        'Reflect concisely on what should be remembered from this episode for future coding tasks.',
        'Output exactly two sections:',
        'CLUSTER_CUE: <short canonical domain, API, symptom, or task-trigger signature for clustering>',
        'LEARNING_PAYLOAD: <concise reusable rule: pitfall/root cause, invariant, and exact fix pattern>',
        '',
        f'Episode summary:\n{episode_summary.strip()[:2400]}',
    ]
    if execution_feedback:
        lines.extend(['', f'Execution feedback:\n{execution_feedback.strip()[:800]}'])
    if teacher_fix:
        lines.extend([
            '',
            'Verified teacher fix (contrast your attempt against this to isolate the exact root cause; '
            'do NOT copy task-specific variable names or hard-coded answers):',
            teacher_fix.strip()[:2000],
        ])
    return '\n'.join(lines)


def parse_dual_learning_chunk(raw_text: str) -> tuple[str, str]:
    """Parse ``CLUSTER_CUE`` and ``LEARNING_PAYLOAD`` from a model's reflection turn."""
    text = str(raw_text or '').strip()
    if not text:
        return '', ''
    cue_m = _CUE_RE.search(text)
    payload_m = _PAYLOAD_RE.search(text)
    cue = cue_m.group(1).strip() if cue_m else ''
    payload = payload_m.group(1).strip() if payload_m else ''
    if not payload:
        # Graceful fallback: strip CLUSTER_CUE line if present, use remainder as payload
        cleaned = _CUE_RE.sub('', text).strip()
        payload = cleaned
    if not cue and payload:
        cue = payload.splitlines()[0].strip()[:160]
    return cue[:240], payload[:1600]


def make_chunk_id(scope: str, task_id: str, cluster_cue: str, learning_payload: str) -> str:
    h = hashlib.sha256(f'{scope}\x00{task_id}\x00{cluster_cue}\x00{learning_payload}'.encode()).hexdigest()[:20]
    return f'chk_{h}'


def cluster_key_alignment_loss(
    cluster_keys: torch.Tensor,
    positive_keys: torch.Tensor,
    *,
    temperature: float = 0.07,
) -> torch.Tensor:
    """Symmetric InfoNCE loss aligning emitted ``cluster_cue`` 128-d keys across sibling episodes and future queries.

    ``cluster_keys`` and ``positive_keys`` both have shape ``[B, key_dim]`` (paired positive sibling/query keys).
    """
    if cluster_keys.ndim != 2 or positive_keys.ndim != 2:
        raise ValueError(f'expected 2D key tensors, got {tuple(cluster_keys.shape)} and {tuple(positive_keys.shape)}')
    if cluster_keys.shape != positive_keys.shape or cluster_keys.shape[0] < 1:
        raise ValueError(f'mismatched or empty key shapes: {tuple(cluster_keys.shape)} vs {tuple(positive_keys.shape)}')
    a = F.normalize(cluster_keys.float(), dim=-1)
    b = F.normalize(positive_keys.float(), dim=-1)
    if a.shape[0] == 1:
        return (1.0 - (a * b).sum(dim=-1)).mean()
    logits = (a @ b.T) / max(1e-4, float(temperature))
    targets = torch.arange(a.shape[0], device=a.device)
    return 0.5 * (F.cross_entropy(logits, targets) + F.cross_entropy(logits.T, targets))


def cluster_chunks_by_key(
    chunks: list[DualLearningChunk],
    *,
    min_sim: float = 0.65,
    max_cluster_size: int = 8,
    partition_by_scope: bool = True,
) -> list[list[DualLearningChunk]]:
    """Fast greedy centroid cosine clustering purely on emitted 128-d ``cluster_key`` (zero external family labels).

    By default (``partition_by_scope=True``), chunks from different KB scopes are never mixed into one cluster so
    repo/function-scoped lessons cannot leak across scopes during Sleep consolidation."""
    if not chunks:
        return []
    max_sz = max(1, int(max_cluster_size))
    thr = float(min_sim)
    clusters: list[list[DualLearningChunk]] = []
    centroids: list[torch.Tensor] = []
    cluster_scopes: list[str] = []
    for ch in chunks:
        k = F.normalize(ch.cluster_key.detach().float().cpu().reshape(-1), dim=-1)
        best_idx = -1
        best_sim = thr
        for idx, c in enumerate(centroids):
            if len(clusters[idx]) >= max_sz:
                continue
            if partition_by_scope and cluster_scopes[idx] != ch.scope:
                continue
            sim = float(torch.dot(k, c).item())
            if sim >= best_sim:
                best_sim = sim
                best_idx = idx
        if best_idx >= 0:
            clusters[best_idx].append(ch)
            # Update normalized running centroid
            keys = torch.stack([
                F.normalize(item.cluster_key.detach().float().cpu().reshape(-1), dim=-1)
                for item in clusters[best_idx]
            ], dim=0)
            centroids[best_idx] = F.normalize(keys.mean(dim=0), dim=-1)
        else:
            clusters.append([ch])
            centroids.append(k)
            cluster_scopes.append(ch.scope)
    return clusters


def format_cluster_synthesis_text(cluster: list[DualLearningChunk]) -> str:
    """Compact ~1-4k token representation of a Sleep cluster (3-8 related Dual Learning Chunks) for the Librarian."""
    if not cluster:
        return ''
    cues = list(dict.fromkeys(ch.cluster_cue.strip() for ch in cluster if ch.cluster_cue.strip()))
    lines = [
        f'Cluster topic cues ({len(cluster)} episodes): ' + ' | '.join(cues[:4]),
        'Episode lessons:',
    ]
    for i, ch in enumerate(cluster):
        lines.append(f'({i + 1}) [{ch.kind}, reward={ch.reward:.2f}] {ch.learning_payload.strip()[:450]}')
    return '\n'.join(lines)


class SleepInbox:
    """Durable SQLite-backed inbox of runtime ``DualLearningChunk`` records for clustered Sleep consolidation."""

    def __init__(self, path: str | Path, *, key_dim: int = 128, value_dim: int = 256):
        self.path = Path(path)
        self.key_dim = int(key_dim)
        self.value_dim = int(value_dim)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(self.path))
        self.conn.execute(
            'CREATE TABLE IF NOT EXISTS sleep_chunks ('
            '  chunk_id TEXT PRIMARY KEY,'
            '  task_id TEXT NOT NULL,'
            '  scope TEXT NOT NULL,'
            '  cluster_cue TEXT NOT NULL,'
            '  learning_payload TEXT NOT NULL,'
            '  cluster_key BLOB NOT NULL,'
            '  mu BLOB,'
            '  log_sigma BLOB,'
            '  compacted_state_id TEXT,'
            '  reward REAL NOT NULL,'
            '  kind TEXT NOT NULL,'
            '  created_at REAL NOT NULL,'
            '  consolidated INTEGER NOT NULL DEFAULT 0'
            ')'
        )
        self.conn.commit()

    def close(self) -> None:
        self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    @staticmethod
    def _to_blob(t: torch.Tensor | None) -> bytes | None:
        if t is None:
            return None
        return t.detach().float().cpu().contiguous().numpy().tobytes()

    @staticmethod
    def _from_blob(blob: bytes | None, dim: int) -> torch.Tensor | None:
        if blob is None:
            return None
        return torch.frombuffer(bytearray(blob), dtype=torch.float32).clone().reshape(dim)

    def enqueue(self, chunk: DualLearningChunk) -> str:
        """Persist one ``DualLearningChunk`` to the Sleep inbox (idempotent on ``chunk_id``)."""
        key = F.normalize(chunk.cluster_key.detach().float().cpu().reshape(self.key_dim), dim=-1)
        mu = None if chunk.mu is None else chunk.mu.detach().float().cpu().reshape(self.value_dim)
        ls = None if chunk.log_sigma is None else chunk.log_sigma.detach().float().cpu().reshape(self.value_dim)
        ts = float(chunk.created_at) if chunk.created_at > 0 else time.time()
        self.conn.execute(
            'INSERT OR REPLACE INTO sleep_chunks '
            '(chunk_id, task_id, scope, cluster_cue, learning_payload, cluster_key, mu, log_sigma, '
            ' compacted_state_id, reward, kind, created_at, consolidated) '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
            (
                str(chunk.chunk_id), str(chunk.task_id), str(chunk.scope),
                str(chunk.cluster_cue), str(chunk.learning_payload),
                self._to_blob(key), self._to_blob(mu), self._to_blob(ls),
                chunk.compacted_state_id, float(chunk.reward), str(chunk.kind), ts,
            ),
        )
        self.conn.commit()
        return str(chunk.chunk_id)

    def pending_chunks(self, *, scope: str | None = None, limit: int = 512) -> list[DualLearningChunk]:
        """Fetch unconsolidated chunks ordered oldest-first."""
        if scope is not None:
            rows = self.conn.execute(
                'SELECT chunk_id, task_id, scope, cluster_cue, learning_payload, cluster_key, mu, log_sigma, '
                '       compacted_state_id, reward, kind, created_at '
                'FROM sleep_chunks WHERE consolidated = 0 AND scope = ? ORDER BY created_at ASC LIMIT ?',
                (str(scope), max(1, int(limit))),
            ).fetchall()
        else:
            rows = self.conn.execute(
                'SELECT chunk_id, task_id, scope, cluster_cue, learning_payload, cluster_key, mu, log_sigma, '
                '       compacted_state_id, reward, kind, created_at '
                'FROM sleep_chunks WHERE consolidated = 0 ORDER BY created_at ASC LIMIT ?',
                (max(1, int(limit)),),
            ).fetchall()
        out: list[DualLearningChunk] = []
        for r in rows:
            ck = self._from_blob(r[5], self.key_dim)
            assert ck is not None
            out.append(DualLearningChunk(
                chunk_id=r[0], task_id=r[1], scope=r[2], cluster_cue=r[3], learning_payload=r[4],
                cluster_key=ck, mu=self._from_blob(r[6], self.value_dim),
                log_sigma=self._from_blob(r[7], self.value_dim), compacted_state_id=r[8],
                reward=float(r[9]), kind=r[10], created_at=float(r[11]),
            ))
        return out

    def mark_consolidated(self, chunk_ids: list[str]) -> int:
        if not chunk_ids:
            return 0
        placeholders = ','.join('?' for _ in chunk_ids)
        cur = self.conn.execute(
            f'UPDATE sleep_chunks SET consolidated = 1 WHERE chunk_id IN ({placeholders})',
            tuple(str(c) for c in chunk_ids),
        )
        self.conn.commit()
        return int(cur.rowcount or 0)

    def consolidate_pending(
        self,
        librarian: NatlangLibrarian,
        *,
        scopes: tuple[str, ...] | None = None,
        min_sim: float = 0.65,
        max_cluster_size: int = 8,
        min_cluster_size: int = 1,
        top_k: int = 5,
        threshold: float = 0.0,
        limit: int = 256,
        partition_by_scope: bool = True,
    ) -> list[dict]:
        """Cluster pending chunks by emitted 128-d ``cluster_key`` (partitioned by scope by default) and run joint
        Librarian KB updates per cluster."""
        pending = self.pending_chunks(limit=limit)
        clusters = cluster_chunks_by_key(
            pending, min_sim=min_sim, max_cluster_size=max_cluster_size, partition_by_scope=partition_by_scope,
        )
        results: list[dict] = []
        for cluster in clusters:
            if len(cluster) < int(min_cluster_size):
                continue
            primary = cluster[0]
            all_cluster_tasks = tuple(sorted({ch.task_id for ch in cluster if ch.task_id}))
            if all_cluster_tasks:
                librarian.kb.admission.check(all_cluster_tasks, what='sleep consolidate')
            cluster_scopes = (primary.scope,) if (partition_by_scope or scopes is None) else tuple(scopes)
            cluster_text = format_cluster_synthesis_text(cluster)
            exclude_tasks = tuple(sorted({ch.task_id for ch in cluster}))
            # Temporarily query with centroid cluster_key (purely runtime-emitted, zero external labels)
            centroid_key = F.normalize(
                torch.stack([F.normalize(ch.cluster_key.float(), dim=-1) for ch in cluster], dim=0).mean(dim=0),
                dim=-1,
            )
            orig_q_fn = librarian.encode_query_fn
            try:
                librarian.encode_query_fn = lambda _text, _ck=centroid_key: _ck
                decision = librarian.propose_edit(
                    cluster_text, scopes=cluster_scopes, exclude_tasks=exclude_tasks,
                    top_k=top_k, threshold=threshold,
                )
            finally:
                librarian.encode_query_fn = orig_q_fn
            mean_reward = sum(ch.reward for ch in cluster) / max(1, len(cluster))
            apply_res = librarian.apply_edit(
                decision,
                task_id=primary.task_id,
                scope=primary.scope,
                kind=primary.kind,
                lift=mean_reward,
            )
            # Register all distinct episode payloads & task provenance from the cluster
            target_scope = apply_res.get('scope')
            target_rid = apply_res.get('record_id')
            if target_scope and target_rid and len(cluster) > 1:
                extra_task_ids = tuple(sorted({extra.task_id for extra in cluster[1:] if extra.task_id}))
                if extra_task_ids and apply_res.get('action') in ('ADD_NEW', 'MERGE', 'REPLACE'):
                    librarian.kb.update_entry_payload(
                        target_scope, target_rid, add_task_ids=extra_task_ids, mark_drifted=False,
                    )
                for extra in cluster[1:]:
                    if extra.learning_payload.strip():
                        librarian.kb.add_experience_view(
                            target_scope, target_rid, extra.learning_payload.strip(),
                            task_id=extra.task_id, lift=extra.reward,
                        )
            self.mark_consolidated([ch.chunk_id for ch in cluster])
            results.append({
                'cluster_size': len(cluster),
                'chunk_ids': [ch.chunk_id for ch in cluster],
                'action': apply_res.get('action', decision.action),
                'record_id': target_rid,
                'scope': target_scope,
                'confidence': decision.confidence,
            })
        return results
