#!/usr/bin/env python3
"""Per-task base pass rates of an exp1 collection (what grpo.py --pass-rates reads), incrementally.

Format: task_id -> {family, finished, scored, successes, timeouts, mean_tokens}. scored = successes plus verified failures
(a wall-clock timeout or an infrastructure error is unscored); mean_tokens = mean generated tokens over finished episodes.
Outcomes of finished episodes are cached (`pass-rate-cache.json` beside the output) so a refresh only scores new ones
(task_rollouts.score without an emit keeps no turns, so memory stays small).

    exp1_pass_rates.py --run collect [--run collect-m1] --out base-pass-rates.json [--loop 1800]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO)]
from natlang_neuralese.common.jsonio import read_jsonl  # noqa: E402
from natlang_neuralese.rl import task_rollouts  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from exp1_collect import is_terminal_finish, journals as attempt_journals  # noqa: E402

BATCH = 60


def refresh(runs, out):
    out = Path(out)
    cache_path = out.with_name('pass-rate-cache.json')
    cache = json.loads(cache_path.read_text()) if cache_path.exists() else {}
    cache = {(k if '/' in k else f'collect/{k}'): v for k, v in cache.items()}   # keys of the first single-run format
    new_total = 0
    for run in [Path(r).resolve() for r in runs]:
        work = run / 'workers'
        entries, journals = [], {}
        for entry in read_jsonl(run / 'queue.jsonl'):
            if f"{run.name}/{entry['key']}" in cache:
                continue
            rows = [row for path in attempt_journals(work, entry['key']) for row in read_jsonl(path)]
            done = [row for row in rows if row.get('event') == 'finish']
            if done and is_terminal_finish(done[-1]) and (Path(entry['output']).is_file() or bool(done[-1].get('resource_limit_reason'))):
                entries.append(entry)
                activity = [row.get('completion_tokens') for row in rows if row.get('event') == 'activity'
                            and row.get('completion_tokens') is not None]
                journals[entry['key']] = ([row for row in rows if row.get('event') in ('start', 'finish')],
                                          activity[-1] if activity else None, done[-1].get('status'))
        scratch = out.with_name(f'pass-rate-scratch-{run.name}')
        for start in range(0, len(entries), BATCH):
            batch = entries[start:start + BATCH]
            scratch.mkdir(exist_ok=True)
            for name in ('packet.jsonl', 'preparation.json'):
                link = scratch / name
                if not link.exists():
                    link.symlink_to(run / name)
            (scratch / 'queue.jsonl').write_text(''.join(json.dumps(e, sort_keys=True) + '\n' for e in batch))
            (scratch / 'journal.jsonl').write_text(''.join(json.dumps(r) + '\n' for e in batch for r in journals[e['key']][0]))
            task_rollouts.score(scratch)
            rewards = {(r['group'], r['sample']): r for r in read_jsonl(scratch / 'rewards.jsonl')}
            for e in batch:
                r = rewards[(e['group'], e['sample'])]
                cache[f"{run.name}/{e['key']}"] = {'task_id': r['task_id'], 'family': r.get('family'), 'reward': r['reward'],
                                                    'outcome': r['outcome'], 'tokens': journals[e['key']][1],
                                                    'status': journals[e['key']][2]}
            cache_path.write_text(json.dumps(cache))
        new_total += len(entries)
    rates = {}
    for item in cache.values():
        rate = rates.setdefault(item['task_id'], {'family': item['family'], 'finished': 0, 'scored': 0, 'successes': 0,
                                                  'timeouts': 0, '_tokens': []})
        rate['finished'] += 1
        # 'scored': the episodes that measured the policy (task_rollouts.pass_rate_counts): one lost to infrastructure
        # is left out, any other unscored one is a failure
        successes, counted = task_rollouts.pass_rate_counts([item])
        rate['scored'] += counted
        rate['successes'] += successes
        rate['timeouts'] += item['status'] == 'timeout' or (item['outcome'] == 'budget_exhaustion' and item['reward'] is None)
        if item['tokens'] is not None:
            rate['_tokens'].append(item['tokens'])
    for rate in rates.values():
        tokens = rate.pop('_tokens')
        rate['mean_tokens'] = round(sum(tokens) / len(tokens)) if tokens else None
    tmp = out.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(sorted(rates.items())), indent=0))
    os.replace(tmp, out)
    return {'tasks': len(rates), 'episodes': len(cache), 'new': new_total,
            'successes': sum(r['successes'] for r in rates.values()), 'scored': sum(r['scored'] for r in rates.values())}


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--run', action='append', required=True, help='collection dir (repeatable)')
    ap.add_argument('--out', required=True)
    ap.add_argument('--loop', type=int, default=0, help='seconds between refreshes (0: once)')
    args = ap.parse_args()
    while True:
        print(json.dumps({'at': time.strftime('%H:%M'), **refresh(args.run, args.out)}), flush=True)
        if not args.loop:
            return
        time.sleep(args.loop)


if __name__ == '__main__':
    main()
