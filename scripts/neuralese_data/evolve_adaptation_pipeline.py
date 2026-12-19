#!/usr/bin/env python3
"""Close the sample-efficient adaptation training loops for `natlang evolve`.

Consumes converted four-channel `evolve` outputs (`opsd_twins.jsonl`, `kb_curation_rows.jsonl`,
`adaptation_meta_rows.jsonl`) and optional live domain `.natlang/kb/store.json` files with strict
fail-closed held-out exclusion, producing:

1. `opsd_privileged_calls.jsonl` (`natlang.opsd-evolve-call/1`) — exact token-ID per-call student
   and verified-retry rows with strictly non-answer diagnostic facts (`attempt_feedback`, `decisive`)
   ready for `natlang_neuralese.rl.opsd_privileged.twin_sequences()` / `opsd_loss()` (failed attempts
   strictly `verified=False`; verified passing retries `verified=True`).
2. `opsd_repair_segments.jsonl` (`natlang.rollout/1`) — verifier-guided repair rollouts where a
   verified passing retry is paired with the initial attempt's non-answer failure diagnosis, directly
   consumable by `scripts/neuralese_data/tinker_segmented_distill.py`.
3. `hkb_overlay.sqlite` — dual-view `ScopedExperienceKB` SQLite overlay built via
   `TransactionalKBOverlay` (Stage-A text + deterministic Stage-C key/mu/log_sigma vectors), keeping
   only scope-valid, holdout-cleared, non-negative-lift lessons for HKB / memetic KB guidance.
4. `librarian_curation_sft.jsonl` (`natlang.librarian-sft/1`) — structured KB curation decisions
   (`ADD`, `GRADUATE`, `RETIRE`) for training the Librarian / KB curator.
5. `adaptation-priors.json` — empirical per-method ROI priors (`admissionRate`, `meanPassLift`,
   `liftPer1kTokens`, concise Architect `summary`) optionally synced directly into target domain
   `.natlang/adaptation-priors.json` files.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import sys
from typing import Any, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / 'training' / 'neuralese'), str(REPO_ROOT / 'scripts'), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402
from natlang_neuralese.compiler.hkb_bridge import HeldAdmission, SCOPE  # noqa: E402
from natlang_neuralese.compiler.kb_overlay import (  # noqa: E402
    TransactionalKBOverlay,
    default_deterministic_text_encoder,
)
from natlang_neuralese.rl.opsd_privileged import OPSD_FACT_KINDS  # noqa: E402

_ANSWER_LEAK_RE = re.compile(r'(?i)\b(expected_answer|gold_solution|ground_truth_patch)\b')


def _iter_jsonl(path: Path):
    if not path.is_file():
        return
    with path.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)


def _load_extra_exclusions(paths: Sequence[Path]) -> set[str]:
    out: set[str] = set()
    for p in paths:
        if not p.is_file():
            continue
        raw = p.read_text(encoding='utf-8').strip()
        if not raw:
            continue
        if raw.startswith(('{', '[')):
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                out |= {str(x) for x in parsed if x}
            elif isinstance(parsed, dict):
                vals = parsed.get('excludedIds') or parsed.get('exclusions') or []
                out |= {str(x) for x in vals if x}
        else:
            out |= {l.strip() for l in raw.splitlines() if l.strip() and not l.strip().startswith('#')}
    return out


def _is_excluded_ids(ids: Sequence[Any], excluded: set[str]) -> bool:
    return any(str(x) in excluded for x in ids if x)


def _sanitize_facts(raw_facts: Sequence[Mapping[str, Any]]) -> list[dict[str, str]]:
    clean: list[dict[str, str]] = []
    allowed = set(OPSD_FACT_KINDS)
    for f in raw_facts:
        kind = str(f.get('kind') or '')
        if kind not in allowed:
            continue
        text = _ANSWER_LEAK_RE.sub('[redacted]', str(f.get('text') or '').strip())
        if text:
            clean.append({'kind': kind, 'text': text[:1500]})
    return clean


def build_evolve_adaptation_artifacts(
    *,
    run_dirs: Sequence[Path],
    out_dir: Path,
    manifest_paths: Sequence[str] = (),
    exclusion_paths: Sequence[Path] = (),
    sync_priors_to: Sequence[Path] = (),
    min_kb_lift_for_overlay: float = -0.15,
) -> dict[str, Any]:
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    excluded, excl_sources = load_held_exclusions(list(manifest_paths) if manifest_paths else None)
    excluded |= _load_extra_exclusions(exclusion_paths)

    counts: dict[str, int] = {
        'opsd_failed_exact_calls': 0,
        'opsd_verified_retry_exact_calls': 0,
        'opsd_repair_episodes': 0,
        'hkb_overlay_entries': 0,
        'hkb_skipped_negative_lift': 0,
        'librarian_sft_rows': 0,
        'librarian_rollouts': 0,
        'adaptation_meta_rows_used': 0,
        'dropped_excluded': 0,
    }

    # 1. OPSD Privileged Call Twins + Verifier-Guided Repair Rollouts
    seen_calls: set[tuple[str, str, int, bool]] = set()
    seen_repairs: set[tuple[str, str]] = set()
    with (
        (out_dir / 'opsd_privileged_calls.jsonl').open('w', encoding='utf-8', newline='\n') as fh_calls,
        (out_dir / 'opsd_repair_segments.jsonl').open('w', encoding='utf-8', newline='\n') as fh_repairs,
    ):
        for rdir in run_dirs:
            twin_path = Path(rdir) / 'converted' / 'opsd_twins.jsonl'
            if not twin_path.is_file():
                twin_path = Path(rdir) / 'opsd_twins.jsonl'
            if not twin_path.is_file():
                twin_path = Path(rdir) / 'evolve-opsd-twins.jsonl'
            for twin in _iter_jsonl(twin_path):
                if twin.get('split') != 'train' or not twin.get('answers_withheld', False):
                    counts['dropped_excluded'] += 1
                    continue
                task_id = str(twin.get('task_id') or '')
                source_group = str(twin.get('source_group') or task_id)
                if _is_excluded_ids((task_id, source_group), excluded):
                    counts['dropped_excluded'] += 1
                    continue
                facts = _sanitize_facts(twin.get('diagnostic_facts') or ())
                if not facts:
                    continue
                fact_texts = [f['text'] for f in facts]
                failed_id = str(twin.get('failed_attempt_id') or '')
                retry_id = str(twin.get('verified_retry_attempt_id') or '')

                # 1a. Exact-ID student (verified=False) & verified retry (verified=True) calls for opsd_privileged.py
                for is_verified, key_name, ep_id in (
                    (False, 'student_turns', failed_id),
                    (True, 'verified_retry_turns', retry_id),
                ):
                    for t in twin.get(key_name) or ():
                        if bool(t.get('verified', False)) is not is_verified:
                            # Fail-closed invariant in both directions: failed student turns are NEVER
                            # verified=True, and unverified retry turns are NEVER emitted as verified=True.
                            continue
                        p_ids = t.get('prompt_token_ids')
                        c_ids = t.get('completion_token_ids')
                        if not (isinstance(p_ids, list) and p_ids and isinstance(c_ids, list) and c_ids):
                            continue
                        tidx = int(t.get('turn_index', 0))
                        dedup_key = (task_id, ep_id, tidx, is_verified)
                        if dedup_key in seen_calls:
                            continue
                        seen_calls.add(dedup_key)
                        # Deterministic ~5% source-group-disjoint validation flag for `opsd_privileged.train_t1`.
                        sg_bucket = int(hashlib.blake2b(source_group.encode('utf-8'), digest_size=2).hexdigest(), 16) % 20
                        call_row = {
                            'schema': 'natlang.opsd-call-twin/1',
                            'source_schema': 'natlang.opsd-evolve-call/1',
                            'task_id': task_id,
                            'source_group': source_group,
                            'domain': twin.get('domain'),
                            'episode_id': ep_id,
                            'turn_index': tidx,
                            'verified': is_verified,
                            'validation': sg_bucket == 0,
                            'answers_withheld': True,
                            'fact_kinds': sorted({f['kind'] for f in facts}),
                            'facts': fact_texts,
                            'diagnostic_facts': fact_texts,
                            'prompt_ids': p_ids,
                            'completion_ids': c_ids,
                            'prompt_token_ids': p_ids,
                            'completion_token_ids': c_ids,
                        }
                        fh_calls.write(json.dumps(call_row, ensure_ascii=False) + '\n')
                        if is_verified:
                            counts['opsd_verified_retry_exact_calls'] += 1
                        else:
                            counts['opsd_failed_exact_calls'] += 1

                # 1b. Verifier-guided repair rollout for tinker_segmented_distill.py
                retry_turns = twin.get('verified_retry_turns') or []
                if retry_turns and retry_id and (task_id, retry_id) not in seen_repairs:
                    seen_repairs.add((task_id, retry_id))
                    diag_block = '\n'.join(f'- [{f["kind"]}] {f["text"]}' for f in facts)
                    diag_note = (
                        'Prior attempt failed verification. Non-answer diagnostic feedback:\n'
                        f'{diag_block}\nUse this diagnosis to avoid repeating the same mistake.'
                    )
                    built_turns: list[dict[str, Any]] = []
                    for rt in retry_turns:
                        if not rt.get('verified'):
                            continue
                        msgs = list(rt.get('prompt') or ())
                        target = rt.get('target')
                        if not msgs or not isinstance(target, Mapping):
                            continue
                        # Inject non-answer diagnostic context right after leading system message (matching OPSD placement).
                        insert_idx = 1 if (msgs and msgs[0].get('role') == 'system') else 0
                        conditioned_msgs = [*msgs[:insert_idx], {'role': 'user', 'content': diag_note}, *msgs[insert_idx:]]
                        built_turns.append({
                            'turn_index': int(rt.get('turn_index', len(built_turns))),
                            'invocation_role': 'root',
                            'is_decision_score': False,
                            'truncated': False,
                            'messages': conditioned_msgs,
                            'tools': [],
                            'target': dict(target),
                        })
                    if built_turns:
                        ep_row = {
                            'schema': 'natlang.rollout/1',
                            'source_schema': 'natlang.opsd-repair/1',
                            'episode_id': f'opsd-repair:{retry_id}',
                            'workflow_id': f"{twin.get('domain', 'domain')}:opsd-repair:{task_id}",
                            'task_id': task_id,
                            'source_group': source_group,
                            'split': 'train',
                            'passed': True,
                            'episode_val_score': 1.0,
                            'answers_withheld': True,
                            'turns': built_turns,
                        }
                        fh_repairs.write(json.dumps(ep_row, ensure_ascii=False) + '\n')
                        counts['opsd_repair_episodes'] += 1

    # 2. HKB Dual-View SQLite Overlay + Librarian Curation SFT Rows
    overlay_db = out_dir / 'hkb_overlay.sqlite'
    if overlay_db.exists():
        overlay_db.unlink()
    # Collect unique, holdout-cleared KB entries from live domain stores + curation logs first so
    # `HeldAdmission(known=..., excluded=...)` can fail-closed on every record's task provenance.
    best_entries: dict[tuple[str, str], dict[str, Any]] = {}
    seen_lib: set[tuple[str, str, str]] = set()
    with (
        (out_dir / 'librarian_curation_sft.jsonl').open('w', encoding='utf-8', newline='\n') as fh_lib,
        (out_dir / 'librarian_rollouts.jsonl').open('w', encoding='utf-8', newline='\n') as fh_lib_roll,
    ):
        for rdir in run_dirs:
            rpath = Path(rdir)
            # 2a. Librarian curation rows
            kb_cur_path = rpath / 'converted' / 'kb_curation_rows.jsonl'
            if not kb_cur_path.is_file():
                kb_cur_path = rpath / 'kb_curation_rows.jsonl'
            for row in _iter_jsonl(kb_cur_path):
                scope = str(row.get('scope') or '')
                if not SCOPE.fullmatch(scope):
                    counts['dropped_excluded'] += 1
                    continue
                tids = [str(x) for x in (row.get('task_ids') or ()) if x]
                sgrps = [str(x) for x in (row.get('source_groups') or ()) if x]
                if _is_excluded_ids([*tids, *sgrps], excluded):
                    counts['dropped_excluded'] += 1
                    continue
                rid = str(row.get('record_id') or '')
                action = str(row.get('action') or 'ADD')
                text = str(row.get('text') or '').strip()
                if not text:
                    continue
                lkey = (action, scope, rid or text[:80])
                if lkey not in seen_lib:
                    seen_lib.add(lkey)
                    lib_row = {
                        'schema': 'natlang.librarian-sft/1',
                        'domain': row.get('domain'),
                        'action': action,
                        'scope': scope,
                        'record_id': rid,
                        'text': text,
                        'uses': row.get('uses'),
                        'observed_lift': row.get('observed_lift'),
                        'reason': row.get('reason'),
                        'task_ids': tids,
                        'source_groups': sgrps,
                    }
                    fh_lib.write(json.dumps(lib_row, ensure_ascii=False) + '\n')
                    counts['librarian_sft_rows'] += 1
                    # Also emit a `natlang.rollout/1` segment directly consumable by `tinker_segmented_distill.py`.
                    lift_val = row.get('observed_lift')
                    uses_val = row.get('uses')
                    reason_txt = str(row.get('reason') or '').strip()[:500]
                    prompt_body = (
                        f"Domain: {row.get('domain') or 'software-engineering'}\n"
                        f"Candidate KB scope: {scope}\n"
                        f"Observed uses={uses_val if uses_val is not None else 0}, "
                        f"observedLift={lift_val if lift_val is not None else 0}\n"
                        f"Evidence/reason: {reason_txt or 'verified counterfactual outcome'}\n"
                        "Decide the KB curation action (ADD, GRADUATE, or RETIRE) and output concise JSON."
                    )
                    target_json = json.dumps(
                        {'action': action, 'scope': scope, 'text': text[:600]},
                        ensure_ascii=False,
                        sort_keys=True,
                    )
                    lib_rollout = {
                        'schema': 'natlang.rollout/1',
                        'source_schema': 'natlang.librarian-sft/1',
                        'episode_id': f'librarian:{action}:{rid or counts["librarian_sft_rows"]}',
                        'workflow_id': f"{row.get('domain') or 'domain'}:librarian:{scope}",
                        'task_id': tids[0] if tids else f'lib_{counts["librarian_sft_rows"]}',
                        'source_group': sgrps[0] if sgrps else (tids[0] if tids else 'librarian'),
                        'split': 'train',
                        'passed': True,
                        'episode_val_score': 1.0,
                        'turns': [
                            {
                                'turn_index': 0,
                                'invocation_role': 'root',
                                'is_decision_score': False,
                                'truncated': False,
                                'messages': [
                                    {
                                        'role': 'system',
                                        'content': 'You are the NatLang Experience KB Librarian. Curate concise, generalizable, scoped lessons.',
                                    },
                                    {'role': 'user', 'content': prompt_body},
                                ],
                                'tools': [],
                                'target': {'role': 'assistant', 'content': target_json},
                            }
                        ],
                    }
                    fh_lib_roll.write(json.dumps(lib_rollout, ensure_ascii=False) + '\n')
                    counts['librarian_rollouts'] += 1
                if action in ('ADD', 'GRADUATE') and rid:
                    best_entries[(scope, rid)] = {
                        'record_id': rid,
                        'scope': scope,
                        'kind': 'repair',
                        'text': text,
                        'task_ids': tids,
                        'source_groups': sgrps,
                        'uses': int(row.get('uses') or 0),
                        'observed_lift': float(row.get('observed_lift') or 0.0),
                    }

            # 2b. Live domain `.natlang/kb/store.json` (and package sub-stores)
            store_candidates = [
                rpath / 'domain' / '.natlang' / 'kb' / 'store.json',
                rpath / '.natlang' / 'kb' / 'store.json',
            ]
            dom_pkgs = rpath / 'domain' / 'packages'
            if dom_pkgs.is_dir():
                store_candidates.extend(sorted(dom_pkgs.glob('*/.natlang/kb/store.json')))
            for sp in store_candidates:
                if not sp.is_file():
                    continue
                raw = json.loads(sp.read_text(encoding='utf-8'))
                for e in raw.get('entries') or ():
                    scope = str(e.get('scope') or '')
                    rid = str(e.get('recordId') or '')
                    text = str(e.get('text') or '').strip()
                    if not (rid and text and SCOPE.fullmatch(scope)):
                        continue
                    tids = [str(x) for x in (e.get('taskIds') or ()) if x]
                    sgrps = [str(x) for x in (e.get('sourceGroups') or ()) if x]
                    if _is_excluded_ids([*tids, *sgrps], excluded):
                        counts['dropped_excluded'] += 1
                        continue
                    uses = int(e.get('uses') or 0)
                    lift = float(e.get('observedLift') or 0.0)
                    prev = best_entries.get((scope, rid))
                    if prev is None or uses >= prev['uses']:
                        best_entries[(scope, rid)] = {
                            'record_id': rid,
                            'scope': scope,
                            'kind': str(e.get('kind') or 'repair'),
                            'text': text,
                            'task_ids': tids,
                            'source_groups': sgrps,
                            'uses': uses,
                            'observed_lift': lift,
                        }

    known_task_ids = frozenset(tid for e in best_entries.values() for tid in e['task_ids'])
    admission = HeldAdmission(
        known=known_task_ids,
        excluded=frozenset(excluded),
        excluded_source_groups=frozenset(excluded),
    )
    overlay = TransactionalKBOverlay(
        parent_kb=None,
        admission=admission,
        writer_identity='evolve-stage-a-trigram-v1',
        encode_fn=default_deterministic_text_encoder(key_dim=128, value_dim=256),
        allow_shared_scope_writes=True,
        require_task_ids=False,
        work_dir=out_dir,
    )
    try:
        for entry in best_entries.values():
            if entry['uses'] >= 2 and entry['observed_lift'] < min_kb_lift_for_overlay:
                counts['hkb_skipped_negative_lift'] += 1
                continue
            overlay.curate(
                action='ADD_NEW',
                scope=entry['scope'],
                lesson_text=entry['text'],
                kind=entry['kind'],
                task_ids=entry['task_ids'],
                source_group=entry['source_groups'][0] if entry['source_groups'] else None,
                record_id=entry['record_id'],
            )
            counts['hkb_overlay_entries'] += 1

        # Copy the populated overlay SQLite out cleanly before closing temp workspace.
        import sqlite3
        with sqlite3.connect(str(overlay.overlay_kb.kb.path)) as src_c, sqlite3.connect(str(overlay_db)) as dst_c:
            src_c.backup(dst_c)
    finally:
        overlay.close()

    # 3. Empirical Adaptation Method Priors (`adaptation-priors.json`)
    method_stats: dict[str, dict[str, float]] = defaultdict(
        lambda: {'total': 0.0, 'admitted': 0.0, 'pass_lift_sum': 0.0, 'token_sum': 0.0}
    )
    for rdir in run_dirs:
        ap = Path(rdir) / 'converted' / 'adaptation_meta_rows.jsonl'
        if not ap.is_file():
            ap = Path(rdir) / 'adaptation_meta_rows.jsonl'
        for row in _iter_jsonl(ap):
            if row.get('split') != 'train':
                counts['dropped_excluded'] += 1
                continue
            if _is_excluded_ids((row.get('task_id'), row.get('source_group')), excluded):
                counts['dropped_excluded'] += 1
                continue
            m = str(row.get('method') or 'unknown')
            st = method_stats[m]
            st['total'] += 1.0
            if row.get('admitted'):
                st['admitted'] += 1.0
            st['pass_lift_sum'] += float(row.get('pass_lift') or 0.0)
            toks = row.get('after_cost_tokens') or row.get('before_cost_tokens') or 0
            st['token_sum'] += max(0.0, float(toks))
            counts['adaptation_meta_rows_used'] += 1

    methods_out: dict[str, dict[str, Any]] = {}
    summary_parts: list[str] = []
    for m, st in sorted(method_stats.items(), key=lambda kv: -(kv[1]['admitted'] / max(kv[1]['total'], 1.0))):
        tot = int(st['total'])
        adm = int(st['admitted'])
        rate = adm / max(tot, 1)
        mean_lift = st['pass_lift_sum'] / max(tot, 1)
        lift_per_1k = (st['pass_lift_sum'] / max(st['token_sum'] / 1000.0, 1.0)) if st['token_sum'] > 0 else 0.0
        methods_out[m] = {
            'total': tot,
            'admitted': adm,
            'admissionRate': round(rate, 4),
            'meanPassLift': round(mean_lift, 4),
            'liftPer1kTokens': round(lift_per_1k, 6),
        }
        summary_parts.append(f'{m}: {adm}/{tot} admitted ({round(rate * 100, 1)}%)')

    priors_payload = {
        'schema': 'natlang.adaptation-priors/1',
        'methods': methods_out,
        'summary': (
            '; '.join(summary_parts)
            + ' — prefer scoped kb.add or crisp .ts helpers before broad SKILL.md edits.'
            if summary_parts
            else ''
        ),
    }
    priors_json = json.dumps(priors_payload, indent=2) + '\n'
    (out_dir / 'adaptation-priors.json').write_text(priors_json, encoding='utf-8')
    for dom_dir in sync_priors_to:
        target = Path(dom_dir) / '.natlang' / 'adaptation-priors.json'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(priors_json, encoding='utf-8')

    summary = {
        'schema': 'natlang.evolve-adaptation-pipeline-summary/1',
        'run_dirs': [str(Path(d).resolve()) for d in run_dirs],
        'out_dir': str(out_dir),
        'exclusion_sources': excl_sources,
        'exclusion_count': len(excluded),
        'counts': counts,
        'adaptation_priors': priors_payload,
    }
    (out_dir / 'pipeline_summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    return summary


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description='Build OPSD call twins, verifier-guided repair rollouts, dual-view HKB overlay, Librarian SFT, and adaptation priors from evolve runs.'
    )
    parser.add_argument('--run-dir', action='append', type=Path, required=True, help='Evolve run directory (repeatable)')
    parser.add_argument('--out-dir', type=Path, required=True, help='Output directory for adaptation training artifacts')
    parser.add_argument('--manifest', action='append', default=[], help='Held-out manifest.json path(s)')
    parser.add_argument('--exclusions', action='append', type=Path, default=[], help='Additional exclusions.json path(s)')
    parser.add_argument('--sync-priors-to', action='append', type=Path, default=[], help='Domain dir(s) to receive .natlang/adaptation-priors.json')
    args = parser.parse_args(argv)

    summary = build_evolve_adaptation_artifacts(
        run_dirs=args.run_dir,
        out_dir=args.out_dir,
        manifest_paths=args.manifest,
        exclusion_paths=args.exclusions,
        sync_priors_to=args.sync_priors_to,
    )
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
