"""CPU unit and live ts-host qualification tests for `scripts/rl_tasks/sources/structured_extraction.py`."""
from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.common import jsonl_write  # noqa: E402
from scripts.rl_tasks.sources import structured_extraction as se  # noqa: E402


def _node_binary() -> str | None:
    dev_dir = Path.home() / '.local' / 'share' / 'natlang-dev'
    if dev_dir.is_dir():
        candidates = sorted(dev_dir.glob('node-v24*/bin/node'))
        if candidates:
            return str(candidates[-1])
    return shutil.which('node')


def _ts_host_runtime_dir() -> Path | None:
    candidates = [
        REPO_ROOT / 'ts-host',
        resolve('repo', 'ts-host'),
    ]
    try:
        common = subprocess.run(
            ['git', 'rev-parse', '--git-common-dir'],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        if common:
            p = Path(common)
            if not p.is_absolute():
                p = (REPO_ROOT / p).resolve()
            candidates.append(p.parent / 'ts-host')
    except (OSError, subprocess.SubprocessError):
        pass
    for path in candidates:
        if (path / 'dist' / 'teacher' / 'curriculum.js').exists():
            return path
    return None


def _write_cord_fixture(path: Path) -> Path:
    """Realistic offline CORD-v2 JSONL fixture (no network required)."""
    rows = [
        {
            'split': 'train',
            'ground_truth': json.dumps({
                'gt_parse': {
                    'menu': [
                        {'nm': 'NASI GORENG', 'cnt': '1', 'price': '35,000'},
                        {'nm': 'ES TEH MANIS', 'cnt': '2', 'price': '14,000'},
                    ],
                    'sub_total': {'subtotal_price': '49,000', 'tax_price': '4,900'},
                    'total': {'total_price': '53,900', 'cashprice': '100,000', 'changeprice': '46,100'},
                },
                'meta': {'version': '2.0.0', 'split': 'train', 'image_id': 101},
                'valid_line': [
                    {'words': [{'text': 'WARUNG BALI', 'quad': {'x1': 10, 'y1': 10}}]},
                    {'words': [{'text': '1', 'quad': {'x1': 10, 'y1': 40}}, {'text': 'NASI GORENG', 'quad': {'x1': 40, 'y1': 40}}, {'text': '35,000', 'quad': {'x1': 200, 'y1': 40}}]},
                    {'words': [{'text': '2', 'quad': {'x1': 10, 'y1': 70}}, {'text': 'ES TEH MANIS', 'quad': {'x1': 40, 'y1': 70}}, {'text': '14,000', 'quad': {'x1': 200, 'y1': 70}}]},
                    {'words': [{'text': 'SUBTOTAL', 'quad': {'x1': 10, 'y1': 100}}, {'text': '49,000', 'quad': {'x1': 200, 'y1': 100}}]},
                    {'words': [{'text': 'TAX 10%', 'quad': {'x1': 10, 'y1': 130}}, {'text': '4,900', 'quad': {'x1': 200, 'y1': 130}}]},
                    {'words': [{'text': 'TOTAL', 'quad': {'x1': 10, 'y1': 160}}, {'text': '53,900', 'quad': {'x1': 200, 'y1': 160}}]},
                    {'words': [{'text': 'CASH', 'quad': {'x1': 10, 'y1': 190}}, {'text': '100,000', 'quad': {'x1': 200, 'y1': 190}}]},
                ],
            }),
        },
        {
            'split': 'train',
            'ground_truth': json.dumps({
                'gt_parse': {
                    'menu': {'nm': 'KOPI SUSU', 'cnt': '1', 'price': '23.000'},
                    'total': {'total_price': '23.000', 'creditcardprice': '23.000'},
                },
                'meta': {'version': '2.0.0', 'split': 'train', 'image_id': 102},
                'valid_line': [
                    {'words': [{'text': 'KEDAI KOPI', 'quad': {'x1': 10, 'y1': 10}}]},
                    {'words': [{'text': '1', 'quad': {'x1': 10, 'y1': 40}}, {'text': 'KOPI SUSU', 'quad': {'x1': 40, 'y1': 40}}, {'text': '23.000', 'quad': {'x1': 200, 'y1': 40}}]},
                    {'words': [{'text': 'TOTAL', 'quad': {'x1': 10, 'y1': 80}}, {'text': '23.000', 'quad': {'x1': 200, 'y1': 80}}]},
                    {'words': [{'text': 'CREDIT CARD', 'quad': {'x1': 10, 'y1': 110}}, {'text': '23.000', 'quad': {'x1': 200, 'y1': 110}}]},
                ],
            }),
        },
        {
            'split': 'train',
            'ground_truth': json.dumps({
                'gt_parse': {
                    'menu': [
                        {'nm': 'WAGYU STEAK', 'cnt': '1', 'price': '210,000'},
                        {'nm': 'MINERAL WATER', 'cnt': '1', 'price': '15,000'},
                    ],
                    'sub_total': {'subtotal_price': '225,000', 'tax_price': '22,500'},
                    'total': {'total_price': '247,500', 'emoneyprice': '247,500'},
                },
                'meta': {'version': '2.0.0', 'split': 'train', 'image_id': 103},
                'valid_line': [
                    {'words': [{'text': 'STEAKHOUSE JKT', 'quad': {'x1': 10, 'y1': 10}}]},
                    {'words': [{'text': '1 WAGYU STEAK', 'quad': {'x1': 10, 'y1': 40}}, {'text': '210,000', 'quad': {'x1': 200, 'y1': 40}}]},
                    {'words': [{'text': '1 MINERAL WATER', 'quad': {'x1': 10, 'y1': 70}}, {'text': '15,000', 'quad': {'x1': 200, 'y1': 70}}]},
                    {'words': [{'text': 'PB1 10%', 'quad': {'x1': 10, 'y1': 100}}, {'text': '22,500', 'quad': {'x1': 200, 'y1': 100}}]},
                    {'words': [{'text': 'TOTAL', 'quad': {'x1': 10, 'y1': 130}}, {'text': '247,500', 'quad': {'x1': 200, 'y1': 130}}]},
                    {'words': [{'text': 'OVO EMONEY', 'quad': {'x1': 10, 'y1': 160}}, {'text': '247,500', 'quad': {'x1': 200, 'y1': 160}}]},
                ],
            }),
        },
        {
            'split': 'train',
            'ground_truth': json.dumps({
                'gt_parse': {
                    'menu': [
                        {'nm': 'BAKSO KUAH', 'cnt': '1', 'price': '40,000'},
                        {'nm': 'TEH TAWAR', 'cnt': '1', 'price': '5,000'},
                    ],
                    'total': {'total_price': '45,000'},
                },
                'meta': {'version': '2.0.0', 'split': 'train', 'image_id': 104},
                'valid_line': [
                    {'words': [{'text': 'BAKSO SOLO', 'quad': {'x1': 10, 'y1': 10}}]},
                    {'words': [{'text': '1 BAKSO KUAH', 'quad': {'x1': 10, 'y1': 40}}, {'text': '40,000', 'quad': {'x1': 200, 'y1': 40}}]},
                    {'words': [{'text': '1 TEH TAWAR', 'quad': {'x1': 10, 'y1': 70}}, {'text': '5,000', 'quad': {'x1': 200, 'y1': 70}}]},
                    {'words': [{'text': 'TOTAL', 'quad': {'x1': 10, 'y1': 100}}, {'text': '45,000', 'quad': {'x1': 200, 'y1': 100}}]},
                ],
            }),
        },
    ]
    jsonl_write(path, rows)
    return path


def _write_sroie_fixture(path: Path) -> Path:
    """Realistic offline SROIE JSONL fixture including a duplicate-vendor pair."""
    rows = [
        {
            'split': 'train',
            'key': 'X00016469670',
            'entities': {
                'company': 'OJC MARKETING SDN BHD',
                'date': '15/01/2019',
                'address': 'NO 2 & 4, JALAN BAYU 4, MASAI, JOHOR',
                'total': '193.00',
            },
            'words': str([
                'OJC MARKETING SDN BHD', 'TAX INVOICE', 'DATE : 15/01/2019',
                'GST 6% : 10.92', 'TOTAL RM 193.00',
            ]),
        },
        {
            'split': 'train',
            'key': 'X00016469671',
            'entities': {
                'company': 'OJC MARKETING SDN BHD',
                'date': '02/01/2019',
                'address': 'NO 2 & 4, JALAN BAYU 4, MASAI, JOHOR',
                'total': '62.50',
            },
            'words': str([
                'OJC MARKETING SDN BHD', 'CASH BILL', 'DATE : 02/01/2019',
                'TOTAL RM 62.50',
            ]),
        },
        {
            'split': 'train',
            'key': 'X00016469672',
            'entities': {
                'company': 'PERNIAGAAN ZHENG HUI',
                'date': '09/02/2018',
                'address': 'LOT 88, TAMAN PERINDUSTRIAN',
                'total': '18.40',
            },
            'words': str([
                'PERNIAGAAN ZHENG HUI', 'OFFICIAL RECEIPT', 'DATE: 09/02/2018',
                'TOTAL: 18.40',
            ]),
        },
        {
            'split': 'train',
            'key': 'X00016469673',
            'entities': {
                'company': 'LIGHTROOM GALLERY SDN BHD',
                'date': '20/03/2018',
                'address': '14 JALAN IMBI, KUALA LUMPUR',
                'total': '112.80',
            },
            'words': str([
                'LIGHTROOM GALLERY SDN BHD', 'TAX INVOICE', 'DATE 20/03/2018',
                'SST 6%: 6.38', 'GRAND TOTAL $112.80',
            ]),
        },
    ]
    jsonl_write(path, rows)
    return path


def _write_nuextract_fixture(path: Path) -> Path:
    """Realistic offline NuExtract-style structured JSONL fixture with explicit Apache-2.0 license."""
    rows = [
        {
            'doc_id': 'sec-8k-001',
            'dataset': 'nuextract',
            'upstream': 'numind/NuExtract-1.5',
            'split': 'train',
            'license': 'Apache-2.0',
            'text': 'On March 14, 2024, Acme Photonics Inc. closed a senior credit facility of $250.00 million led by Meridian Bank.',
            'fields': {
                'vendor': 'Acme Photonics Inc.',
                'date': '2024-03-14',
                'total': 250.0,
                'facility_type': 'senior credit facility',
            },
        },
    ]
    jsonl_write(path, rows)
    return path


# ------------------------------------------------------------------ 1. Parsing, licenses, dedup

def test_numeric_parsers_and_permissive_license_validation():
    assert se.parse_idr_amount('54,600') == 54600
    assert se.parse_idr_amount('36.001') == 36001
    assert se.parse_idr_amount('Rp 1,591,600') == 1591600
    assert se.parse_idr_amount('27500') == 27500
    assert se.parse_idr_amount('ambiguous 12.34.5') is None

    assert se.parse_decimal_amount('193.00') == 193.0
    assert se.parse_decimal_amount('$8.20') == 8.2
    assert se.parse_decimal_amount('RM 1,234.50') == 1234.5
    assert se.parse_decimal_amount('not-a-number') is None

    assert se.validate_permissive_license('CC-BY-4.0') == 'CC-BY-4.0'
    assert se.validate_permissive_license('Apache-2.0') == 'Apache-2.0'
    with pytest.raises(ValueError, match='PERMISSIVE_LICENSES'):
        se.validate_permissive_license('GPL-3.0')
    with pytest.raises(ValueError, match='PERMISSIVE_LICENSES'):
        se.validate_permissive_license('')


def test_loaders_schema_dedup_and_non_permissive_rejection(tmp_path: Path):
    cord_records = se.load_cord_v2(_write_cord_fixture(tmp_path / 'cord.jsonl'))
    assert len(cord_records) == 4
    assert all(r['license'] == 'CC-BY-4.0' for r in cord_records)
    assert {r['fields']['payment_method'] for r in cord_records} == {'cash', 'card', 'emoney', 'unknown'}

    sroie_records = se.load_sroie(_write_sroie_fixture(tmp_path / 'sroie.jsonl'))
    assert len(sroie_records) == 4
    assert all(r['license'] == 'CC-BY-4.0' for r in sroie_records)
    assert all(r['source_groups'] for r in sroie_records)

    nu_records = se.load_structured_jsonl(_write_nuextract_fixture(tmp_path / 'nu.jsonl'))
    assert len(nu_records) == 1
    assert nu_records[0]['license'] == 'Apache-2.0'

    # Non-permissive row must fail closed.
    bad_jsonl = tmp_path / 'bad.jsonl'
    jsonl_write(bad_jsonl, [{
        'doc_id': 'x1',
        'dataset': 'nuextract',
        'upstream': 'example/prop',
        'split': 'train',
        'license': 'Proprietary',
        'text': 'Invoice text.',
        'fields': {'total': 10.0},
    }])
    with pytest.raises(ValueError, match='PERMISSIVE_LICENSES'):
        se.load_structured_jsonl(bad_jsonl)

    # Cross-split identical OCR text deduplicates and pins strictly to train.
    dup_a = {**sroie_records[0], 'upstream_split': 'train'}
    dup_b = {**sroie_records[0], 'doc_id': 'sroie:DUP', 'upstream_split': 'test', 'source_groups': ['sroie:DUP']}
    deduped = se._deduplicate_records([dup_a, dup_b])
    assert len(deduped) == 1
    assert deduped[0]['upstream_split'] == 'train'
    assert 'sroie:DUP' in deduped[0]['source_groups']


# ------------------------------------------------------------------ 2. Oracles, schema, blindness, held exclusion

def test_triage_and_batch_oracles_and_strict_neuralese_structure(tmp_path: Path):
    assert se.evaluate_triage_tier(20.0, has_tax=False, manager_min=40.0, audit_min=150.0) == 'auto_approve'
    assert se.evaluate_triage_tier(50.0, has_tax=False, manager_min=40.0, audit_min=150.0) == 'manager_review'
    assert se.evaluate_triage_tier(65.0, has_tax=True, manager_min=40.0, audit_min=150.0) == 'audit_hold'
    assert se.evaluate_triage_tier(160.0, has_tax=False, manager_min=40.0, audit_min=150.0) == 'audit_hold'

    sroie_records = se.load_sroie(_write_sroie_fixture(tmp_path / 'sroie.jsonl'))
    cord_records = se.load_cord_v2(_write_cord_fixture(tmp_path / 'cord.jsonl'))
    nu_records = se.load_structured_jsonl(_write_nuextract_fixture(tmp_path / 'nu.jsonl'))

    built = se.build_cases_from_records(
        [*sroie_records, *cord_records, *nu_records],
        modes=se.MODES,
        bottleneck_mode='strict_handle',
        batch_size=4,
        enforce_held_exclusion=False,
    )
    by_mode = {m: [c for c in built if c['curriculum']['external']['structured_extraction']['mode'] == m] for m in se.MODES}
    assert len(by_mode['system1_extract']) == 9
    sroie_extract = next(c for c in by_mode['system1_extract'] if c['curriculum']['external']['structured_extraction']['dataset'] == 'sroie')
    assert 'date only, without time' in sroie_extract['semantics']['files']['extract_document.nl']
    assert len(by_mode['system1_triage']) == 9
    assert len(by_mode['strict_neuralese_batch']) == 2  # 1 SROIE batch + 1 CORD batch

    for case in built:
        assert case['version'] == 'natlang.program/2'
        assert case['license'] in se.PERMISSIVE_LICENSES
        assert case['source_groups']
        assert case['curriculum']['split_group'] in case['source_groups']

    # Verify strict blind-parent Neuralese contract on batch cases.
    sroie_batch = next(c for c in by_mode['strict_neuralese_batch'] if c['curriculum']['external']['structured_extraction']['dataset'] == 'sroie')
    files = sroie_batch['semantics']['files']
    assert set(files.keys()) == {
        'reconcile_batch.nl',
        'reconcile_batch/inspect_document.nl',
        'reconcile_batch/find_highest_spend.nl',
        'reconcile_batch/check_budget_status.nl',
        'reconcile_batch/flag_anomaly.nl',
    }
    assert sroie_batch['semantics']['service_scopes'] == {'documents': ['reconcile_batch/inspect_document.nl']}
    assert 'documents' in sroie_batch['semantics']['services']
    # Root inputs MUST NOT leak any raw OCR text or vendor names!
    inputs_json = json.dumps(sroie_batch['semantics']['inputs'])
    assert 'OJC MARKETING' not in inputs_json
    assert 'PERNIAGAAN' not in inputs_json
    # Strict handle typing: ONLY `{ doc_id: string }`, zero vendor/total in visible DocumentAssessment.
    assert 'returns: "Neuralese<DocumentAssessment>"' in files['reconcile_batch/inspect_document.nl']
    assert se.STRICT_DOC_ASSESSMENT_T in files['reconcile_batch/inspect_document.nl']
    assert 'vendor' not in files['reconcile_batch/inspect_document.nl'].split('---')[1]
    # Downstream blind decision leaves.
    for leaf in ('find_highest_spend', 'check_budget_status', 'flag_anomaly'):
        src = files[f'reconcile_batch/{leaf}.nl']
        assert 'readout: decision' in src
        assert 'Neuralese<DocumentAssessment>[]' in src
    # SROIE fixture has duplicate vendor (OJC MARKETING SDN BHD appears twice).
    assert sroie_batch['semantics']['expected']['anomaly_flag'] in ('duplicate_vendor', 'both')
    # All constituent source_groups are preserved on the batch case!
    for rec in sroie_records:
        for grp in rec['source_groups']:
            assert grp in sroie_batch['source_groups']


def test_held_exclusion_filters_and_fails_closed(tmp_path: Path):
    sroie_records = se.load_sroie(_write_sroie_fixture(tmp_path / 'sroie.jsonl'))
    cases = se.build_cases_from_records(sroie_records, modes=('system1_extract',), enforce_held_exclusion=False)
    assert len(cases) == 4

    fake_held = tmp_path / 'fake_held.json'
    fake_held.write_text(
        json.dumps({
            'schema': 'natlang.rl-held-reservations/1',
            'groups': ['sroie:X00016469670'],
        }),
        encoding='utf-8',
    )
    with pytest.raises(ValueError, match='overlap held_eval.training_exclusion_ids'):
        se.verify_zero_held_overlap(cases, held_manifest=fake_held)

    kept, excluded = se.filter_held_excluded(cases, held_manifest=fake_held)
    assert len(excluded) == 1
    assert len(kept) == 3
    assert all('sroie:X00016469670' not in c['source_groups'] for c in kept)
    se.verify_zero_held_overlap(kept, held_manifest=fake_held)


# ------------------------------------------------------------------ 3. Live ts-host verify.mjs, structure_smoke.mjs & runtime parent blindness

@pytest.mark.parametrize('bottleneck_mode', ['strict_handle', 'structured'])
def test_live_ts_host_verify_smoke_and_runtime_parent_blindness(tmp_path: Path, bottleneck_mode: str):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    sroie_records = se.load_sroie(_write_sroie_fixture(tmp_path / 'sroie.jsonl'))
    cord_records = se.load_cord_v2(_write_cord_fixture(tmp_path / 'cord.jsonl'))
    nu_records = se.load_structured_jsonl(_write_nuextract_fixture(tmp_path / 'nu.jsonl'))
    built = se.build_cases_from_records(
        [*sroie_records, *cord_records, *nu_records],
        modes=se.MODES,
        bottleneck_mode=bottleneck_mode,
        batch_size=4,
        max_per_mode=3,
        enforce_held_exclusion=True,
    )
    assert len(built) >= 6
    sample = tmp_path / 'cases.jsonl'
    jsonl_write(sample, built)

    # 1. Official scripts/rl_tasks/verify.mjs (reference pass + negative control fail + alias pass).
    verify_dir = tmp_path / f'verify_{bottleneck_mode}'
    proc = subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(sample), str(verify_dir), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    report = json.loads((verify_dir / 'verification.json').read_text(encoding='utf-8'))
    summary = report['summary']
    assert summary['cases'] == len(built), proc.stdout + proc.stderr
    assert summary['kept'] == len(built), report['failures']
    assert summary['reference_ok'] == len(built)
    assert summary['wrong_controls'] >= len(built) * 2
    assert summary['wrong_accepted'] == 0
    assert summary['wrong_errors'] == 0
    assert summary['alias_rejected'] == 0

    # 2. Official scripts/rl_tasks/structure_smoke.mjs (full multi-hop Neuralese + readout: decision execution).
    smoke_path = tmp_path / f'smoke_{bottleneck_mode}.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(sample), str(smoke_path), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] >= len(built)
    assert smoke['summary']['accepted'] == smoke['summary']['runs']
    assert smoke['summary']['failed'] == []

    batch_results = [r for r in smoke['results'] if 'strict_neuralese_batch' in r['key']]
    assert len(batch_results) >= 2
    for res in batch_results:
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls']['inspect_document'] == 4
        assert res['child_calls']['find_highest_spend'] == 1
        assert res['child_calls']['check_budget_status'] == 1
        assert res['child_calls']['flag_anomaly'] == 1
        assert res['neuralese_refs_in_graph'] > 0

    # 3. Runtime parent blindness enforcement: root `reconcile_batch.nl` calling `documents.read_document` MUST fail!
    batch_only = tmp_path / f'batch_only_{bottleneck_mode}.jsonl'
    batch_cases = [c for c in built if c['curriculum']['external']['structured_extraction']['mode'] == 'strict_neuralese_batch']
    jsonl_write(batch_only, batch_cases[:1])

    blind_script = tmp_path / 'check_blindness.mjs'
    blind_script.write_text(
        (
            'import fs from "node:fs";\n'
            'const [runtime, samplePath] = process.argv.slice(2);\n'
            'const { executeProgram } = await import(runtime + "/dist/teacher/collector.js");\n'
            'const { TOOLS_PROMPT } = await import(runtime + "/dist/native/prompt.js");\n'
            'const record = JSON.parse(fs.readFileSync(samplePath, "utf8").split("\\n").filter(Boolean)[0]);\n'
            'let step = 0;\n'
            'const toolOutputs = [];\n'
            'const driver = async (req) => {\n'
            '  for (const m of req.messages) if (m.role === "tool") toolOutputs.push(String(m.content));\n'
            '  if (step++ === 0) return { calls: [["eval", { code: "return await documents.read_document({ doc_id: doc_ids[0] });", finish: true }]] };\n'
            '  return { calls: [["return_result", { status: "failed", reason: "documents unavailable as expected" }]] };\n'
            '};\n'
            'const run = await executeProgram(record, driver, { contextTokens: 16384, maxTurns: 4, rootSeed: 0, sourceReferenceOnly: true, runId: "blindness-doc-test", runLabel: "blindness-doc-test", systemPrompt: TOOLS_PROMPT });\n'
            'console.log(JSON.stringify({ status: run.outcome.status, accepted: run.outcome.accepted, toolOutputs }));\n'
        ),
        encoding='utf-8',
    )
    blind_proc = subprocess.run(
        [node, str(blind_script), str(runtime), str(batch_only)],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ},
    )
    blind = json.loads(blind_proc.stdout.strip().splitlines()[-1])
    assert blind['accepted'] is not True
    combined = '\n'.join(blind['toolOutputs'])
    assert 'documents' in combined
    assert 'callable-scope' in combined
    assert 'unavailable in this call' in combined
