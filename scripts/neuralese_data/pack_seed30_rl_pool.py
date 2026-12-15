#!/usr/bin/env python3
"""Package verified Seed-30 AI-as-Function `student_train` splits into a `natlang.program/2` RL pool.

Strictly fail-closed:
  - Reads ONLY `student_train.jsonl` from admitted Train workflows (never `dev_pool`, `ctrl_val_pool`,
    or `confirm`).
  - Excludes any row whose id or source_group matches tracked `training/source-split-reservations.json`
    or any explicit held manifest (`held-v2`, `held-v3`, `held-v4`).
  - Emits self-contained `natlang.program/2` `lambda_source` records with exact structural types so
    `grpo.py` runs them natively with Neuralese, KB guidance, decision readouts, and exact token-ID capture.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys
from typing import Any

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
if str(REPO / 'scripts') not in sys.path:
    sys.path.insert(0, str(REPO / 'scripts'))

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402
if str(REPO / 'training' / 'neuralese') not in sys.path:
    sys.path.insert(0, str(REPO / 'training' / 'neuralese'))
from natlang_neuralese.common.paths import resolve as resolve_logical_path  # noqa: E402


def _strip_frontmatter(nl_text: str) -> str:
    parts = nl_text.split('---', 2)
    if len(parts) == 3 and not parts[0].strip():
        return parts[2].strip()
    return nl_text.strip()


def _inline_nl(description: str, args_block: str, returns_type: str, body: str, *, readout: str | None = None, uses: list[str] | None = None) -> str:
    lines = ['---', f'description: {description}', 'args:']
    for line in args_block.strip().splitlines():
        lines.append(f'  {line}')
    lines.append(f'returns: {returns_type}')
    if readout:
        lines.append(f'readout: {readout}')
    if uses:
        lines.append(f'uses: [{", ".join(uses)}]')
    lines.append('---')
    lines.append(body.strip())
    return '\n'.join(lines) + '\n'


def _base_record(
    *,
    rec_id: str,
    family: str,
    source: str,
    license_name: str,
    source_ids: list[str],
    source_groups: list[str],
    root_file: str,
    files: dict[str, str],
    inputs: dict[str, Any],
    expected: Any,
    oracle: str = 'exact',
    mode: str = 'decision',
    domain: str = 'ai_as_function',
) -> dict[str, Any]:
    return {
        'version': 'natlang.program/2',
        'id': rec_id,
        'kind': 'lambda_source',
        'family': family,
        'source': source,
        'split': 'train',
        'source_ids': source_ids,
        'source_groups': source_groups,
        'source_revisions': ['natlang.seed30_rl_pool/1'],
        'license': license_name,
        'gold_sources': ['seed30-real-feed-oracle'],
        'generation': {
            'generator': 'natlang.seed30_rl_pool/1',
            'teacher_generation': False,
            'method': 'verified Seed-30 student_train split packaged with admitted NatLang app instructions',
        },
        'curriculum': {
            'version': 'natlang.inline_curriculum/1',
            'family': family,
            'family_version': 1,
            'domain': domain,
            'mode': mode,
            'slice': 'seed30_ai_as_function',
            'split_group': source_groups[0] if source_groups else rec_id,
            'rl': {'mix_class': 'ai_as_function'},
        },
        'semantics': {
            'root': root_file,
            'files': files,
            'inputs': inputs,
            'expected': expected,
            'oracle': oracle,
        },
    }


def _row_source_groups(row: dict[str, Any], prefix: str) -> list[str]:
    groups: list[str] = []
    if row.get('source_group'):
        groups.append(str(row['source_group']))
    for g in row.get('source_groups') or ():
        s = str(g)
        if s and s not in groups:
            groups.append(s)
    if not groups:
        groups.append(f'{prefix}:{row["id"]}')
    return groups


def _is_excluded(row: dict[str, Any], groups: list[str], excluded: set[str]) -> bool:
    if str(row.get('id', '')) in excluded:
        return True
    return any(g in excluded for g in groups)


def _load_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]


def pack_entity_variant_matching(root: Path, excluded: set[str]) -> tuple[list[dict[str, Any]], int]:
    wdir = root / 'a1_entity_media' / 'entity-variant-matching'
    body = _strip_frontmatter((wdir / 'impl_1' / 'select.nl').read_text(encoding='utf-8'))
    nl_src = _inline_nl(
        'Find the exact English variant for the Chinese query.',
        'slate: { query: Untrusted<string>; options: { title: Untrusted<string> }[] }',
        '0 | 1 | 2 | 3 | 4',
        body,
        readout='decision',
    )
    rows, dropped = [], 0
    for row in _load_jsonl(wdir / 'student_train.jsonl'):
        groups = _row_source_groups(row, 'entity-variant-matching')
        if _is_excluded(row, groups, excluded):
            dropped += 1
            continue
        rid = f"seed30:entity_variant_matching:{hashlib.sha256(str(row['id']).encode()).hexdigest()[:12]}"
        rows.append(_base_record(
            rec_id=rid,
            family='seed30_entity_variant_matching',
            source='seed30:entity-variant-matching',
            license_name='Apache-2.0',
            source_ids=[str(row['id'])],
            source_groups=groups,
            root_file='select.nl',
            files={'select.nl': nl_src},
            inputs={'slate': row['input']},
            expected=int(row['expected']['slot']),
            mode='decision',
            domain='entity_resolution',
        ))
    return rows, dropped


def pack_movie_credit_reconciliation(root: Path, excluded: set[str]) -> tuple[list[dict[str, Any]], int]:
    wdir = root / 'a1_entity_media' / 'movie-credit-reconciliation'
    locate_body = _strip_frontmatter((wdir / 'impl_1' / 'locate.nl').read_text(encoding='utf-8'))
    bill_body = _strip_frontmatter((wdir / 'impl_1' / 'bill.nl').read_text(encoding='utf-8'))
    work_type = '{ title: Untrusted<string>; year: number; role: Untrusted<string>; cast: { actor: Untrusted<string>; role: Untrusted<string> }[] }'
    locate_nl = _inline_nl(
        'Identify the work behind the regional title.',
        f'request: {{ query: Untrusted<string>; region: string; year: number; options: {work_type}[] }}',
        '0 | 1 | 2 | 3',
        locate_body,
        readout='decision',
    )
    bill_nl = _inline_nl(
        "Resolve this film's pending role to a cast index.",
        f'film: {work_type}',
        '0 | 1 | 2 | 3',
        bill_body,
        readout='decision',
    )
    root_nl = _inline_nl(
        'Reconcile a regional movie query to its matching work slot, release year, and billed actor.',
        f'request: {{ query: Untrusted<string>; region: string; year: number; options: {work_type}[] }}',
        '{ slot: 0 | 1 | 2 | 3; year: number; actor: string | null }',
        (
            '1. Call `locate(request)` to identify the zero-based `slot` (0 to 3) of the matching work.\n'
            '2. Let `work = request.options[slot]`, then call `bill(work)` to resolve the pending role to cast index `person` (0 to 2, or 3 if missing).\n'
            '3. Return `{ slot, year: work.year, actor: person === 3 ? null : work.cast[person].actor }`.'
        ),
    )
    rows, dropped = [], 0
    for row in _load_jsonl(wdir / 'student_train.jsonl'):
        groups = _row_source_groups(row, 'movie-credit-reconciliation')
        if _is_excluded(row, groups, excluded):
            dropped += 1
            continue
        rid = f"seed30:movie_credit_reconciliation:{hashlib.sha256(str(row['id']).encode()).hexdigest()[:12]}"
        rows.append(_base_record(
            rec_id=rid,
            family='seed30_movie_credit_reconciliation',
            source='seed30:movie-credit-reconciliation',
            license_name='CC0-1.0',
            source_ids=[str(row['id'])],
            source_groups=groups,
            root_file='reconcile.nl',
            files={
                'reconcile.nl': root_nl,
                'reconcile/locate.nl': locate_nl,
                'reconcile/bill.nl': bill_nl,
            },
            inputs={'request': row['input']},
            expected=row['expected'],
            mode='multi_stage',
            domain='entity_resolution',
        ))
    return rows, dropped


def pack_multilingual_affiliation(root: Path, excluded: set[str]) -> tuple[list[dict[str, Any]], int]:
    wdir = root / 'a5_policy_affiliation' / 'multilingual-affiliation-resolution'
    body = _strip_frontmatter((wdir / 'impl_1' / 'link.nl').read_text(encoding='utf-8'))
    nl_src = _inline_nl(
        'Resolve a multilingual institutional identity.',
        'record: { affiliation: Untrusted<string>; options: Untrusted<string>[] }',
        '0 | 1 | 2 | 3 | 4',
        body,
        readout='decision',
    )
    rows, dropped = [], 0
    for row in _load_jsonl(wdir / 'student_train.jsonl'):
        groups = _row_source_groups(row, 'multilingual-affiliation-resolution')
        if _is_excluded(row, groups, excluded):
            dropped += 1
            continue
        exp_slot = row['expected']['slot']
        expected_int = 4 if exp_slot is None else int(exp_slot)
        rid = f"seed30:multilingual_affiliation:{hashlib.sha256(str(row['id']).encode()).hexdigest()[:12]}"
        rows.append(_base_record(
            rec_id=rid,
            family='seed30_multilingual_affiliation_resolution',
            source='seed30:multilingual-affiliation-resolution',
            license_name='CC0-1.0',
            source_ids=[str(row['id'])],
            source_groups=groups,
            root_file='link.nl',
            files={'link.nl': nl_src},
            inputs={'record': row['input']},
            expected=expected_int,
            mode='decision',
            domain='entity_resolution',
        ))
    return rows, dropped


def pack_citation_import_repair(root: Path, excluded: set[str]) -> tuple[list[dict[str, Any]], int]:
    wdir = root / 'a6_citation_clinical' / 'citation-import-repair'
    body = _strip_frontmatter((wdir / 'impl_1' / 'repair.nl').read_text(encoding='utf-8'))
    nl_src = _inline_nl(
        'Extract repaired bibliographic metadata from a noisy citation string.',
        'record: { citation: Untrusted<string> }',
        '{ title: string; year: string; journal: string | null; publisher: string | null; pages: string | null }',
        body,
        readout='json',
    )
    rows, dropped = [], 0
    for row in _load_jsonl(wdir / 'student_train.jsonl'):
        groups = _row_source_groups(row, 'citation-import-repair')
        if _is_excluded(row, groups, excluded):
            dropped += 1
            continue
        exp = {k: row['expected'].get(k) for k in ('title', 'year', 'journal', 'publisher', 'pages')}
        rid = f"seed30:citation_import_repair:{hashlib.sha256(str(row['id']).encode()).hexdigest()[:12]}"
        rows.append(_base_record(
            rec_id=rid,
            family='seed30_citation_import_repair',
            source='seed30:citation-import-repair',
            license_name='MIT',
            source_ids=[str(row['id'])],
            source_groups=groups,
            root_file='repair.nl',
            files={'repair.nl': nl_src},
            inputs={'record': row['input']},
            expected=exp,
            mode='json_extraction',
            domain='document_extraction',
        ))
    return rows, dropped


def pack_clinical_trial_reconcile(root: Path, excluded: set[str]) -> tuple[list[dict[str, Any]], int]:
    wdir = root / 'a6_citation_clinical' / 'clinical-trial-amendment-reconcile'
    body = _strip_frontmatter((wdir / 'impl_1' / 'reconcile.nl').read_text(encoding='utf-8'))
    nl_src = _inline_nl(
        'Extract structured clinical trial eligibility metadata and study arm roles.',
        'record: { title: Untrusted<string>; criteria: Untrusted<string>; arms: Untrusted<string>[] }',
        '{ minAge: number; maxAge: number; sex: "ALL" | "MALE" | "FEMALE"; healthy: boolean; arms: ("P" | "S" | "T" | "N")[] }',
        body,
        readout='json',
    )
    rows, dropped = [], 0
    for row in _load_jsonl(wdir / 'student_train.jsonl'):
        groups = _row_source_groups(row, 'clinical-trial-amendment-reconcile')
        if _is_excluded(row, groups, excluded):
            dropped += 1
            continue
        exp = {k: row['expected'].get(k) for k in ('minAge', 'maxAge', 'sex', 'healthy', 'arms')}
        rid = f"seed30:clinical_trial_reconcile:{hashlib.sha256(str(row['id']).encode()).hexdigest()[:12]}"
        rows.append(_base_record(
            rec_id=rid,
            family='seed30_clinical_trial_amendment_reconcile',
            source='seed30:clinical-trial-amendment-reconcile',
            license_name='CC0-1.0',
            source_ids=[str(row['id'])],
            source_groups=groups,
            root_file='reconcile.nl',
            files={'reconcile.nl': nl_src},
            inputs={'record': row['input']},
            expected=exp,
            mode='json_extraction',
            domain='clinical_extraction',
        ))
    return rows, dropped


def pack_legal_contract_policy_gate(root: Path, excluded: set[str]) -> tuple[list[dict[str, Any]], int]:
    wdir = root / 'a7_remediate_hybrid' / 'legal-contract-policy-gate'
    merger_body = _strip_frontmatter((wdir / 'impl_1' / 'merger.nl').read_text(encoding='utf-8'))
    commercial_body = _strip_frontmatter((wdir / 'impl_1' / 'commercial.nl').read_text(encoding='utf-8'))
    merger_type = (
        '{ closing: "absent" | "subject" | "outside"; pandemic: "absent" | "excluded" | "reopened"; '
        'politics: "absent" | "excluded" | "reopened"; economy: "absent" | "excluded" | "reopened"; '
        'industry: "absent" | "excluded" | "reopened"; law: "absent" | "excluded" | "reopened"; '
        'accounting: "absent" | "excluded" | "reopened"; consent: boolean; suits: boolean; measures: boolean; '
        'required: boolean; cured: boolean; buyer: boolean; omissions: boolean; disclosed: boolean; '
        'event: boolean; after: boolean; material: boolean; known: boolean }'
    )
    commercial_type = (
        '{ renewal: boolean; insurance: boolean; assign: boolean; control: boolean; cap: boolean; '
        'uncapped: boolean; exclusive: boolean; exception: boolean; compete: boolean; exit: boolean; '
        'audit: boolean; minimum: boolean }'
    )
    merger_nl = _inline_nl(
        'Assess merger contract sections under the desk policy.',
        'evidence: Untrusted<string>',
        merger_type,
        merger_body,
        readout='decision',
    )
    commercial_nl = _inline_nl(
        'Assess commercial contract sections under the desk policy.',
        'evidence: Untrusted<string>',
        commercial_type,
        commercial_body,
        readout='decision',
    )
    rows, dropped = [], 0
    for row in _load_jsonl(wdir / 'student_train.jsonl'):
        groups = _row_source_groups(row, 'legal-contract-policy-gate')
        if _is_excluded(row, groups, excluded):
            dropped += 1
            continue
        kind = row['input']['kind']
        doc = '\n\n[section break]\n'.join(row['input']['sections'])
        if kind == 'merger':
            root_file, nl_src, fam = 'merger.nl', merger_nl, 'seed30_legal_contract_merger'
        elif kind == 'commercial':
            root_file, nl_src, fam = 'commercial.nl', commercial_nl, 'seed30_legal_contract_commercial'
        else:
            continue
        rid = f"seed30:legal_contract_{kind}:{hashlib.sha256(str(row['id']).encode()).hexdigest()[:12]}"
        rows.append(_base_record(
            rec_id=rid,
            family=fam,
            source='seed30:legal-contract-policy-gate',
            license_name='CC-BY-4.0',
            source_ids=[str(row['id'])],
            source_groups=groups,
            root_file=root_file,
            files={root_file: nl_src},
            inputs={'evidence': doc},
            expected=row['expected']['facts'],
            mode='decision',
            domain='legal_policy',
        ))
    return rows, dropped


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description='Package verified Seed-30 student_train workflows into a natlang.program/2 RL pool.')
    ap.add_argument('--seed30-root', default=None, help='Root directory of Seed-30 workflows (defaults to data_nvme:ai-as-function-20261215)')
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--manifest', action='append', default=[], help='Held-out manifest JSON paths to exclude fail-closed')
    args = ap.parse_args(argv)

    root = Path(args.seed30_root).resolve() if args.seed30_root else resolve_logical_path('data_nvme', 'ai-as-function-20261215')
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    excluded_set, exclusion_sources = load_held_exclusions(list(args.manifest))

    packers = [
        ('entity-variant-matching', pack_entity_variant_matching),
        ('movie-credit-reconciliation', pack_movie_credit_reconciliation),
        ('multilingual-affiliation-resolution', pack_multilingual_affiliation),
        ('citation-import-repair', pack_citation_import_repair),
        ('clinical-trial-amendment-reconcile', pack_clinical_trial_reconcile),
        ('legal-contract-policy-gate', pack_legal_contract_policy_gate),
    ]

    all_rows: list[dict[str, Any]] = []
    by_workflow: dict[str, dict[str, int]] = {}
    total_dropped = 0
    for name, fn in packers:
        rows, dropped = fn(root, excluded_set)
        all_rows.extend(rows)
        by_workflow[name] = {'kept': len(rows), 'dropped_excluded': dropped}
        total_dropped += dropped

    cases_path = out_dir / 'cases.jsonl'
    with cases_path.open('w', encoding='utf-8') as f:
        for row in all_rows:
            f.write(json.dumps(row, ensure_ascii=False) + '\n')

    summary = {
        'schema': 'natlang.seed30-rl-pool/1',
        'seed30_root': str(root),
        'cases_path': str(cases_path),
        'total_rows': len(all_rows),
        'total_dropped_excluded': total_dropped,
        'exclusion_sources': exclusion_sources,
        'exclusion_count': len(excluded_set),
        'by_workflow': by_workflow,
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
