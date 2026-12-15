#!/usr/bin/env python3
"""CLI wrapper for open-ended discovery provenance capture, job-feed matching, and pilot join verification.

Supports diverse, unproscribed collector workflows with zero hardcoded queries or topic biases:
  - ``fetch``: snapshot a public URL/API with SHA-256 provenance receipt.
  - ``record``: append an open-ended ``job`` or ``feed`` evidence card to the discovery ledger.
  - ``match``: pair discovered job leads against candidate public feeds.
  - ``verify-pilot``: run the 4-point 10-sample join/leakage/heuristic qualification check.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Sequence

REPO = Path(__file__).resolve().parents[1]
if str(REPO / 'training' / 'neuralese') not in sys.path:
    sys.path.insert(0, str(REPO / 'training' / 'neuralese'))

from natlang_neuralese.data.discovery_kit import (  # noqa: E402
    DiscoveryLedger,
    EvidenceCard,
    fetch_public_artifact,
    match_jobs_and_feeds,
    verify_pilot_join,
)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Open-ended discovery provenance, matching, and pilot verification.')
    sub = parser.add_subparsers(dest='cmd', required=True)

    p_fetch = sub.add_parser('fetch', help='Fetch and hash a public artifact URL with provenance receipt')
    p_fetch.add_argument('--url', required=True)
    p_fetch.add_argument('--snapshot-dir', type=Path, default=None)

    p_rec = sub.add_parser('record', help='Append a job or feed evidence card JSON to a ledger')
    p_rec.add_argument('--ledger', type=Path, required=True)
    p_rec.add_argument('--card-json', type=Path, required=True)

    p_match = sub.add_parser('match', help='Match job cards against feed cards in a ledger')
    p_match.add_argument('--ledger', type=Path, required=True)
    p_match.add_argument('--min-score', type=float, default=0.15)
    p_match.add_argument('--top-k', type=int, default=3)

    p_pilot = sub.add_parser('verify-pilot', help='Verify a 10-sample joined pilot JSONL file')
    p_pilot.add_argument('--samples', type=Path, required=True)

    args = parser.parse_args(argv)
    if args.cmd == 'fetch':
        rec = fetch_public_artifact(args.url, snapshot_dir=args.snapshot_dir)
        print(json.dumps(rec.__dict__, indent=2, sort_keys=True))
        return 0
    if args.cmd == 'record':
        obj = json.loads(args.card_json.read_text(encoding='utf-8'))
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
        )
        added = DiscoveryLedger(args.ledger).add(card)
        print(json.dumps({'added': added, 'card_id': card.card_id}, indent=2))
        return 0
    if args.cmd == 'match':
        ledger = DiscoveryLedger(args.ledger)
        matches = match_jobs_and_feeds(
            ledger.list_cards(kind='job'),
            ledger.list_cards(kind='feed'),
            min_score=float(args.min_score),
            top_k_per_job=int(args.top_k),
        )
        print(json.dumps({'matches': matches}, indent=2, sort_keys=True))
        return 0
    if args.cmd == 'verify-pilot':
        rows = [json.loads(line) for line in args.samples.read_text(encoding='utf-8').splitlines() if line.strip()]
        report = verify_pilot_join(rows)
        print(json.dumps(report, indent=2, sort_keys=True))
        return 0 if report['qualified'] else 1
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
