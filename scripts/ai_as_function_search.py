#!/usr/bin/env python3
"""Materialize the discovery recipe into a reproducible offline queue for web scouts.

Agents supply evidence and semantic decisions. This command handles exact expansion,
deduplication and receipt replay. It never submits searches or counts proposals as hits.
"""
from __future__ import annotations

import argparse
from datetime import date, timedelta
import hashlib
from itertools import product, zip_longest
import json
from pathlib import Path
from string import Formatter

DEFAULT_RECIPE = Path(__file__).resolve().parents[1] / 'plans' / 'AI_AS_FUNCTION_SEARCH.json'


def _digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def _fields(pattern):
    return list(dict.fromkeys(key for _, key, _, _ in Formatter().parse(pattern) if key))


def _combinations(pattern, seeds):
    keys = _fields(pattern)
    # Rotate the inner dimension so a prefix of the queue covers multiple values
    # of each dimension even when a family has more candidates than its allocation.
    dimensions = [seeds[k] for k in keys]
    for offsets in product(*(range(len(values)) for values in reversed(dimensions))):
        indices = list(reversed(offsets))
        values = [vs[sum(indices[:i+1]) % len(vs)] for i, vs in enumerate(dimensions)]
        yield pattern.format(**dict(zip(keys, values))), None


def _followups(pattern, cards):
    for card in cards:
        if all(isinstance(card.get(k), str) and card[k].strip() for k in _fields(pattern)):
            yield pattern.format(**card), card['id']


def plan_searches(recipe, cutoff, cards=(), receipts=()):
    """Use UTC dates and half-open windows. Replaying a cutoff preserves completed slots."""
    families = recipe['families']
    if sum(f['initial'] for f in families) != recipe['targets']['initial']['searches']:
        raise ValueError('Family allocations must add up to the campaign target')
    cards = sorted(cards, key=lambda x: x['id'])
    if len({c['id'] for c in cards}) != len(cards) or any(not c['id'].strip() for c in cards):
        raise ValueError('Supply unique evidence card IDs')
    done = {}
    for receipt in receipts:
        if receipt['status'] != 'complete':
            continue
        key = receipt['query_id']
        through = date.fromisoformat(receipt['cutoff'])
        if through > cutoff:
            raise ValueError('Receipt is newer than the requested cutoff')
        done[key] = max(done.get(key, date.min), through)
    seen = set()
    queue, counts = [], {}
    for family in families:
        name = family['name']
        streams = [_followups(pattern, cards) if name == 'expansion'
                   else _combinations(pattern, recipe['seeds']) for pattern in family['patterns']]
        candidates = (item for row in zip_longest(*streams) for item in row if item is not None)
        selected = complete = 0
        for query, parent in candidates:
            query = ' '.join(query.split())
            key = _digest([recipe['locale'], query.casefold()])
            if key in seen:
                continue
            seen.add(key)
            selected += 1
            prev = done.get(key)
            if prev is None or (cutoff - prev).days >= recipe['refresh_days']:
                start = (prev - timedelta(days=recipe['overlap_days']) if prev else
                         cutoff - timedelta(days=recipe['initial_days']))
                queue.append(dict(query_id=key, family=name, query=query, evidence_id=parent,
                                  start=start.isoformat(), cutoff=cutoff.isoformat(),
                                  operation='refresh' if prev else 'initial'))
            else:
                complete += 1
            if selected == family['initial']:
                break
        counts[name] = dict(selected=selected, current=complete, queued=selected-complete,
                            unfilled=family['initial']-selected)
    return dict(recipe_sha256=_digest(recipe), evidence_sha256=_digest(cards), cutoff=cutoff.isoformat(),
                locale=recipe['locale'], results_per_page=recipe['results_per_page'],
                counts=counts, queue=queue)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cutoff', required=True, type=date.fromisoformat)
    parser.add_argument('--recipe', type=Path, default=DEFAULT_RECIPE)
    parser.add_argument('--cards', type=Path, help='JSONL of reviewed evidence fields for follow-up searches')
    parser.add_argument('--receipts', type=Path, help='JSONL of query_id, cutoff and status for prior searches')
    args = parser.parse_args()

    def rows(path):
        return [json.loads(line) for line in path.read_text().splitlines() if line.strip()] if path else []

    report = plan_searches(json.loads(args.recipe.read_text()), args.cutoff, rows(args.cards), rows(args.receipts))
    print(json.dumps(report, sort_keys=True, ensure_ascii=False))


if __name__ == '__main__':
    main()
