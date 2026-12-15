"""Open-ended, unbiased discovery, provenance capture, and dataset-to-job matching kit.

Design principle: never proscribe, circumscribe, or bias how task collectors explore.
This module contains NO hardcoded search queries, occupations, industries, or keyword lists.
Instead, it supplies crisp, general-purpose mechanisms that ANY diverse collector agent
(catalog walker, repo miner, archive explorer, domain specialist) can compose:
  1. ``fetch_public_artifact`` — provenance-tracked public HTTP/file snapshotter (URL, UTC time,
     content SHA-256, untrusted-evidence boundary, zero personal/auth headers).
  2. ``DiscoveryLedger`` — schema-flexible append-only JSONL store for ``JobLead`` and ``FeedLead``
     evidence cards carrying arbitrary task-specific metadata, with URL/digest deduplication.
  3. ``match_jobs_and_feeds`` — open-ended pairing of jobs and candidate feeds (lexical overlap or
     caller-supplied semantic/NatLang scorer).
  4. ``verify_pilot_join`` — fast 10-sample join/leakage/heuristic check before building a full feed.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
import hashlib
import json
from pathlib import Path
import re
import time
from typing import Any, Callable, Mapping, Sequence
import urllib.request


@dataclass(frozen=True)
class ArtifactReceipt:
    url: str
    fetched_at_utc: str
    http_status: int
    content_type: str
    content_sha256: str
    byte_length: int
    snapshot_path: str | None = None
    text_preview: str = ''


@dataclass(frozen=True)
class EvidenceCard:
    """Flexible discovery card for either a recurring job demand signal or a candidate real data feed."""

    card_id: str
    kind: str  # 'job' | 'feed'
    title: str
    summary: str
    source_urls: tuple[str, ...]
    evidence_sha256s: tuple[str, ...] = ()
    tags: tuple[str, ...] = ()
    collector_notes: str = ''
    # Unrestricted task-specific metadata owned entirely by each collector process.
    metadata: Mapping[str, Any] = field(default_factory=dict)
    created_at_utc: str = ''


def _utc_now() -> str:
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def _canonical_tokens(text: str) -> set[str]:
    return {tok for tok in re.findall(r'[a-z0-9]{2,}', str(text or '').lower())}


def fetch_public_artifact(
    url: str,
    *,
    snapshot_dir: Path | None = None,
    timeout_s: float = 15.0,
    max_bytes: int = 2_000_000,
    preview_chars: int = 1200,
    opener: Callable[..., Any] | None = None,
) -> ArtifactReceipt:
    """Fetch a public URL/API cleanly with provenance digest and optional immutable local snapshot."""
    clean_url = str(url).strip()
    if not (clean_url.startswith('https://') or clean_url.startswith('http://')):
        raise ValueError(f'fetch_public_artifact requires http(s) URL, got {url!r}')
    req = urllib.request.Request(
        clean_url,
        headers={'User-Agent': 'natlang-discovery-collector/1.0 (public-data-provenance)'},
        method='GET',
    )
    open_fn = opener or urllib.request.urlopen
    with open_fn(req, timeout=float(timeout_s)) as resp:
        status = int(getattr(resp, 'status', 200))
        headers = getattr(resp, 'headers', {}) or {}
        ctype = str(headers.get('Content-Type') or 'application/octet-stream')
        raw = resp.read(int(max_bytes) + 1)
        if len(raw) > int(max_bytes):
            raw = raw[:int(max_bytes)]

    digest = hashlib.sha256(raw).hexdigest()
    snap_path: str | None = None
    if snapshot_dir is not None:
        snapshot_dir.mkdir(parents=True, exist_ok=True)
        dest = snapshot_dir / f'{digest[:24]}.bin'
        if not dest.exists():
            dest.write_bytes(raw)
        snap_path = str(dest)

    try:
        preview = raw.decode('utf-8', errors='replace')[:int(preview_chars)]
    except Exception:
        preview = ''

    return ArtifactReceipt(
        url=clean_url,
        fetched_at_utc=_utc_now(),
        http_status=status,
        content_type=ctype,
        content_sha256=digest,
        byte_length=len(raw),
        snapshot_path=snap_path,
        text_preview=preview,
    )


class DiscoveryLedger:
    """Append-only, schema-flexible evidence store for diverse task-specific collectors."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._cards: dict[str, EvidenceCard] = {}
        self._seen_keys: set[str] = set()
        if self.path.exists():
            self._load()

    def _dedup_key(self, kind: str, source_urls: Sequence[str], title: str) -> str:
        norm_urls = sorted({str(u).strip().rstrip('/') for u in source_urls if str(u).strip()})
        payload = json.dumps([kind, norm_urls, ' '.join(title.lower().split())], sort_keys=True)
        return hashlib.sha256(payload.encode('utf-8')).hexdigest()

    def _load(self) -> None:
        with self.path.open('r', encoding='utf-8') as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                obj = json.loads(line)
                card = EvidenceCard(
                    card_id=str(obj['card_id']),
                    kind=str(obj['kind']),
                    title=str(obj['title']),
                    summary=str(obj['summary']),
                    source_urls=tuple(obj.get('source_urls') or ()),
                    evidence_sha256s=tuple(obj.get('evidence_sha256s') or ()),
                    tags=tuple(obj.get('tags') or ()),
                    collector_notes=str(obj.get('collector_notes') or ''),
                    metadata=dict(obj.get('metadata') or {}),
                    created_at_utc=str(obj.get('created_at_utc') or ''),
                )
                self._cards[card.card_id] = card
                self._seen_keys.add(self._dedup_key(card.kind, card.source_urls, card.title))

    def add(self, card: EvidenceCard) -> bool:
        """Append a card if not already present by ID or canonical (kind, source_urls, title)."""
        if card.kind not in ('job', 'feed'):
            raise ValueError(f'card.kind must be "job" or "feed", got {card.kind!r}')
        dkey = self._dedup_key(card.kind, card.source_urls, card.title)
        if card.card_id in self._cards or dkey in self._seen_keys:
            return False
        stamped = EvidenceCard(
            **{**asdict(card), 'created_at_utc': card.created_at_utc or _utc_now()}
        )
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open('a', encoding='utf-8') as fh:
            fh.write(json.dumps(asdict(stamped), ensure_ascii=False, sort_keys=True) + '\n')
        self._cards[stamped.card_id] = stamped
        self._seen_keys.add(dkey)
        return True

    def list_cards(self, *, kind: str | None = None) -> list[EvidenceCard]:
        items = list(self._cards.values())
        if kind is not None:
            items = [c for c in items if c.kind == kind]
        return sorted(items, key=lambda c: c.card_id)


def match_jobs_and_feeds(
    jobs: Sequence[EvidenceCard],
    feeds: Sequence[EvidenceCard],
    *,
    scorer: Callable[[EvidenceCard, EvidenceCard], float] | None = None,
    min_score: float = 0.15,
    top_k_per_job: int = 3,
) -> list[dict[str, Any]]:
    """Pair job leads against candidate real feeds using either a custom semantic/NatLang scorer or token Jaccard."""

    def _default_score(job: EvidenceCard, feed: EvidenceCard) -> float:
        jt = _canonical_tokens(f'{job.title} {job.summary} {" ".join(job.tags)} {json.dumps(job.metadata, sort_keys=True)}')
        ft = _canonical_tokens(f'{feed.title} {feed.summary} {" ".join(feed.tags)} {json.dumps(feed.metadata, sort_keys=True)}')
        if not jt or not ft:
            return 0.0
        inter = len(jt & ft)
        return float(inter / max(1.0, (len(jt) * len(ft)) ** 0.5))

    score_fn = scorer or _default_score
    matches: list[dict[str, Any]] = []
    for job in jobs:
        scored: list[tuple[float, EvidenceCard]] = []
        for feed in feeds:
            s = float(score_fn(job, feed))
            if s >= float(min_score):
                scored.append((s, feed))
        scored.sort(key=lambda pair: (-pair[0], pair[1].card_id))
        for score, feed in scored[:max(1, int(top_k_per_job))]:
            matches.append({
                'job_id': job.card_id,
                'job_title': job.title,
                'feed_id': feed.card_id,
                'feed_title': feed.title,
                'score': round(score, 4),
            })
    matches.sort(key=lambda m: (-m['score'], m['job_id'], m['feed_id']))
    return matches


def verify_pilot_join(
    samples: Sequence[Mapping[str, Any]],
    *,
    forbidden_input_keys: Sequence[str] = ('expected', 'ground_truth', 'label', 'answer', 'oracle'),
    heuristic_fn: Callable[[Mapping[str, Any]], Any] | None = None,
    held_exclusion_ids: Sequence[str] = (),
    min_samples: int = 10,
    min_source_groups: int = 3,
    max_heuristic_accuracy: float = 0.50,
) -> dict[str, Any]:
    """Run the 4-point lead qualification check on ~10 real joined samples before full feed extraction."""
    errors: list[str] = []
    held = {str(x).strip() for x in held_exclusion_ids}
    seen: set[str] = set()
    forbidden = {str(k).lower() for k in forbidden_input_keys}
    groups: set[str] = set()
    heuristic_hits = 0

    if len(samples) < int(min_samples):
        errors.append(f'need at least {min_samples} joined samples, got {len(samples)}')

    for idx, row in enumerate(samples):
        cid = str(row['id']).strip() if row.get('id') is not None else ''
        if not cid:
            errors.append(f'sample at index {idx} is missing id')
        elif cid in seen:
            errors.append(f'duplicate sample id {cid!r}')
        seen.add(cid)
        grp = str(row.get('source_group') or row.get('group') or '').strip()
        if cid in held or (grp and grp in held):
            errors.append(f'sample {cid!r} collides with held exclusions')
        if grp:
            groups.add(grp)
        else:
            errors.append(f'sample {cid!r} is missing source_group')
        inp = row.get('input')
        if not isinstance(inp, Mapping) or not inp:
            errors.append(f'sample {cid!r} must provide a non-empty decision-time input dict')
        else:
            leaked = []
            pending = [inp]
            while pending:
                value = pending.pop()
                if isinstance(value, Mapping):
                    leaked.extend(k for k in value if str(k).strip().lower() in forbidden)
                    pending.extend(value.values())
                elif isinstance(value, list):
                    pending.extend(value)
            if leaked:
                errors.append(f'sample {cid!r} leaks outcome keys in input: {leaked}')
        if 'expected' not in row:
            errors.append(f'sample {cid!r} is missing independent expected outcome')
        elif heuristic_fn is not None:
            try:
                if heuristic_fn(inp if isinstance(inp, Mapping) else {}) == row['expected']:
                    heuristic_hits += 1
            except Exception as exc:
                errors.append(f'heuristic failed on sample {cid!r}: {exc}')

    if len(groups) < int(min_source_groups):
        errors.append(f'need at least {min_source_groups} independent source groups, got {len(groups)}')

    heur_rate = (heuristic_hits / len(samples)) if (samples and heuristic_fn is not None) else None
    if heur_rate is not None and heur_rate > float(max_heuristic_accuracy) + 1e-9:
        errors.append(
            f'trivial heuristic solved {heur_rate:.2%} > {max_heuristic_accuracy:.0%} of pilot samples; '
            'reject as non-semantic lookup'
        )

    return {
        'qualified': len(errors) == 0,
        'sampleCount': len(samples),
        'sourceGroups': len(groups),
        'heuristicRate': heur_rate,
        'errors': errors,
    }
