"""CPU unit and qualification tests for the ContractNLI flagship workflow (`contract_nli_audit`)."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.sources import contract_nli as cn  # noqa: E402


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


def _synthetic_doc(doc_id: int, split: str, text: str, verdicts: dict[str, str] | None = None) -> dict:
    parts = [p for p in text.split('\n') if p]
    spans = []
    pos = 0
    for part in parts:
        start = text.index(part, pos)
        end = start + len(part)
        spans.append([start, end])
        pos = end
    base_verdicts = {c: 'not_mentioned' for c in cn.CLAUSES}
    if verdicts:
        base_verdicts.update(verdicts)
    ev = {c: ([] if base_verdicts[c] == 'not_mentioned' else [0]) for c in cn.CLAUSES}
    return {
        'upstream_split': split,
        'doc_id': doc_id,
        'file_name': f'synth-{doc_id}.pdf',
        'document_type': 'synthetic',
        'url': '',
        'text': text,
        'spans': spans,
        'verdicts': base_verdicts,
        'evidence_spans': ev,
    }


def _synthetic_clause_specs() -> dict[str, dict[str, str]]:
    return {
        c: {'id': c, 'short_description': f'Short {c}', 'hypothesis': f'Hypothesis text for {c}.'}
        for c in cn.CLAUSES
    }


# ------------------------------------------------------------------ 1. Deduplication & split pinning

def test_union_find_dedup_catches_prefix_and_shingle_cross_split_dups():
    shared_prefix = (
        'CONFIDENTIALITY AND NON-DISCLOSURE AGREEMENT ENTERED INTO BY AND BETWEEN ALPHA CORP AND BETA LLC '
        'REGARDING EVALUATION OF PROPRIETARY TECHNOLOGY AND BUSINESS INFORMATION UNDER DELAWARE LAW EFFECTIVE TODAY'
    )
    assert len(cn.normalize_prefix(shared_prefix, 200)) == 200

    # Pair 1: shared first-200-char normalized prefix (case/whitespace variation) across train and test.
    doc_pref_train = _synthetic_doc(
        1, 'train',
        shared_prefix + '\nSection A unique train body alpha beta gamma delta.\nSection B unique train ending.\nSection C closing.',
    )
    doc_pref_test = _synthetic_doc(
        2, 'test',
        '  ' + shared_prefix.lower().replace(' ', '   ') + '\nCompletely different test suffix one two three.\nAnother distinct paragraph.\nFinal clause.',
    )

    # Pair 2: distinct prefixes, high 5-word shingle overlap (Jaccard >= 0.45) across dev and test.
    shared_body = (
        'The Receiving Party shall maintain all Confidential Information in strict confidence using reasonable care.\n'
        'No license or right under any patent copyright or trademark is granted by this Agreement.\n'
        'Upon termination of this Agreement the Receiving Party shall promptly return or destroy all copies.\n'
        'This obligation of confidentiality shall survive termination for five years from disclosure.\n'
    )
    doc_sh_dev = _synthetic_doc(3, 'dev', 'Header One for Dev NDA.\n' + shared_body + 'Dev trailer clause.')
    doc_sh_test = _synthetic_doc(4, 'test', 'Different Title for Test NDA.\n' + shared_body + 'Test trailer clause.')

    # Transitive chain: train <-> dev <-> test (doc 5 ~ doc 6 ~ doc 7).
    half_a = ' '.join(f'toka{i}' for i in range(40))
    half_b = ' '.join(f'tokb{i}' for i in range(40))
    half_c = ' '.join(f'tokc{i}' for i in range(40))
    doc_chain_train = _synthetic_doc(5, 'train', f'{half_a}\n{half_b}\nending one')
    doc_chain_dev = _synthetic_doc(6, 'dev', f'{half_a}\n{half_b}\n{half_c}')
    doc_chain_test = _synthetic_doc(7, 'test', f'{half_b}\n{half_c}\nending three')

    # Pure distinct documents in each split.
    doc_pure_train = _synthetic_doc(8, 'train', 'Pure train alpha.\nDistinct words one two three.\nMore pure train lines.')
    doc_pure_dev = _synthetic_doc(9, 'dev', 'Pure dev bravo.\nCompletely unrelated vocabulary four five.\nMore pure dev lines.')
    doc_pure_test = _synthetic_doc(10, 'test', 'Pure test charlie.\nOrthogonal legal text seven eight nine.\nMore pure test lines.')

    clusters, report = cn.cluster_documents([
        doc_pref_train, doc_pref_test,
        doc_sh_dev, doc_sh_test,
        doc_chain_train, doc_chain_dev, doc_chain_test,
        doc_pure_train, doc_pure_dev, doc_pure_test,
    ])

    assert report['total_documents'] == 10
    assert report['total_clusters'] == 6
    assert report['cross_split_cluster_count'] == 3
    assert report['pure_train_clusters'] == 1
    assert report['pure_dev_clusters'] == 1
    assert report['pure_test_clusters'] == 1

    # Every cross-split cluster is assigned strictly to train (never dev or confirm).
    cross = [c for c in clusters if c['cross_split']]
    assert len(cross) == 3
    for cluster in cross:
        assert cluster['assigned_split'] == 'train'
        assert cluster['pure_split'] is None

    # Verify the exact merges occurred.
    member_sets = [frozenset(m['doc_id'] for m in c['members']) for c in clusters]
    assert frozenset({1, 2}) in member_sets
    assert frozenset({3, 4}) in member_sets
    assert frozenset({5, 6, 7}) in member_sets
    assert frozenset({8}) in member_sets
    assert frozenset({9}) in member_sets
    assert frozenset({10}) in member_sets


# ------------------------------------------------------------------ 2. Section splitting

@pytest.mark.parametrize('n_spans,chars_per_span', [(5, 80), (24, 320), (140, 260)])
def test_partition_sections_bounds_and_exact_span_preservation(n_spans: int, chars_per_span: int):
    lines = [f'Span {i:03d}: ' + ('clause text ' * max(1, chars_per_span // 12)).strip() for i in range(n_spans)]
    text = '\n\n'.join(lines)
    spans = []
    pos = 0
    for line in lines:
        start = text.index(line, pos)
        end = start + len(line)
        spans.append([start, end])
        pos = end

    sections = cn.partition_sections(text, spans)
    assert cn.MIN_SECTIONS <= len(sections) <= cn.MAX_SECTIONS
    assert [s['section_id'] for s in sections] == [f'sec-{i + 1}' for i in range(len(sections))]

    covered: list[int] = []
    for sec in sections:
        assert sec['text']
        for idx in sec['span_indices']:
            covered.append(idx)
            a, b = spans[idx]
            rel_a = a - sec['char_start']
            rel_b = b - sec['char_start']
            assert sec['text'][rel_a:rel_b] == text[a:b]
    assert covered == list(range(n_spans))


# ------------------------------------------------------------------ 3. Intake policies & oracle

def test_intake_policies_v1_v2a_v2b_truth_table():
    base = {
        'nda-1': 'entailed',
        'nda-2': 'contradicted',
        'nda-7': 'entailed',
        'nda-16': 'entailed',
        'nda-19': 'not_mentioned',
        'nda-20': 'not_mentioned',
    }
    assert cn.evaluate_intake_policy(base, 'v1') == 'approve'
    assert cn.evaluate_intake_policy(base, 'v2a') == 'approve'
    assert cn.evaluate_intake_policy(base, 'v2b') == 'approve'

    # nda-20 entailed -> approve in v1/v2b, reject in v2a
    archival = {**base, 'nda-20': 'entailed'}
    assert cn.evaluate_intake_policy(archival, 'v1') == 'approve'
    assert cn.evaluate_intake_policy(archival, 'v2a') == 'reject'
    assert cn.evaluate_intake_policy(archival, 'v2b') == 'approve'

    # nda-16 not entailed, nda-19 entailed -> redline in v1/v2a, approve in v2b
    survival = {**base, 'nda-16': 'not_mentioned', 'nda-19': 'entailed'}
    assert cn.evaluate_intake_policy(survival, 'v1') == 'redline'
    assert cn.evaluate_intake_policy(survival, 'v2a') == 'redline'
    assert cn.evaluate_intake_policy(survival, 'v2b') == 'approve'

    # nda-16 not entailed AND nda-19 not entailed -> redline in all
    neither = {**base, 'nda-16': 'not_mentioned', 'nda-19': 'not_mentioned'}
    assert cn.evaluate_intake_policy(neither, 'v1') == 'redline'
    assert cn.evaluate_intake_policy(neither, 'v2a') == 'redline'
    assert cn.evaluate_intake_policy(neither, 'v2b') == 'redline'

    # nda-7 contradicted or nda-2 entailed -> reject in all
    for bad in ({**base, 'nda-7': 'contradicted'}, {**base, 'nda-2': 'entailed'}):
        for pv in ('v1', 'v2a', 'v2b'):
            assert cn.evaluate_intake_policy(bad, pv) == 'reject'


def test_oracle_accepts_reference_and_rejects_wrong_clause_or_disposition():
    expected = {
        'nda_id': 'nda-42',
        'verdicts': {
            'nda-1': 'entailed',
            'nda-2': 'contradicted',
            'nda-7': 'entailed',
            'nda-16': 'entailed',
            'nda-19': 'entailed',
            'nda-20': 'not_mentioned',
        },
        'disposition': 'approve',
    }
    ok = cn.score_audit_result(expected, expected)
    assert ok['exact'] is True
    assert ok['clause_accuracy'] == 1.0
    assert ok['disposition_correct'] is True
    assert ok['graded_score'] == 1.0

    wrong_disp = {**expected, 'disposition': 'redline'}
    r1 = cn.score_audit_result(wrong_disp, expected)
    assert r1['exact'] is False
    assert r1['clause_accuracy'] == 1.0
    assert r1['disposition_correct'] is False
    assert r1['graded_score'] == pytest.approx(6 / 7)

    wrong_clause = {**expected, 'verdicts': {**expected['verdicts'], 'nda-1': 'not_mentioned'}}
    r2 = cn.score_audit_result(wrong_clause, expected)
    assert r2['exact'] is False
    assert r2['clause_matches'] == 5
    assert r2['clause_accuracy'] == pytest.approx(5 / 6)
    assert r2['disposition_correct'] is True
    assert r2['graded_score'] == pytest.approx(6 / 7)
    assert r2['mismatched_clauses'] == ['nda-1']

    extra_clause = {**expected, 'verdicts': {**expected['verdicts'], 'nda-99': 'entailed'}}
    assert cn.score_audit_result(extra_clause, expected)['exact'] is False
    assert cn.score_audit_result({'nda_id': 'nda-999', 'verdicts': expected['verdicts'], 'disposition': 'approve'}, expected)['exact'] is False
    assert cn.score_audit_result('not-a-dict', expected)['exact'] is False


# ------------------------------------------------------------------ 4. Natlang program structure & blindness

def test_generated_program_structure_and_parent_blindness_metadata():
    doc = _synthetic_doc(
        77, 'test',
        'Section one obligations.\nSection two third parties.\nSection three return of information.\nSection four survival.',
        verdicts={'nda-7': 'entailed', 'nda-16': 'entailed'},
    )
    clusters, _ = cn.cluster_documents([doc])
    case = cn.make_nda_case(clusters[0], _synthetic_clause_specs(), split='confirm', policy_version='v1')

    files = case['semantics']['files']
    expected_paths = {
        'review_nda.nl',
        'review_nda/inspect_section.nl',
        'review_nda/inspect_section/touches_clause.nl',
        'review_nda/adjudicate_clause.nl',
        'review_nda/apply_intake_policy.nl',
    }
    assert set(files.keys()) == expected_paths

    # Parent blindness: root inputs never carry raw NDA text, and `contract` is scoped only to inspect_section.
    assert set(case['semantics']['inputs'].keys()) == {'nda_id', 'section_ids', 'clauses'}
    assert 'Section one obligations' not in json.dumps(case['semantics']['inputs'])
    assert case['semantics']['service_scopes'] == {'contract': ['review_nda/inspect_section.nl']}
    assert 'contract' in case['semantics']['services']

    # Typed Neuralese handoff and readout: decision leaves.
    assert 'returns: "Neuralese<SectionAssessment>"' in files['review_nda/inspect_section.nl']
    assert 'readout: decision' in files['review_nda/inspect_section/touches_clause.nl']
    assert 'readout: decision' in files['review_nda/adjudicate_clause.nl']
    assert 'assessments: "Neuralese<SectionAssessment>[]"' in files['review_nda/adjudicate_clause.nl']
    assert 'readout: decision' in files['review_nda/apply_intake_policy.nl']

    # Cluster-level custody identifiers match exactly.
    expected_group = clusters[0]['cluster_group']
    assert expected_group.startswith('contract-nli:cluster-')
    assert case['source_groups'] == [expected_group]
    assert case['curriculum']['split_group'] == expected_group


def test_verify_zero_held_overlap_fails_closed(tmp_path: Path):
    held_manifest = tmp_path / 'fake_held.json'
    held_manifest.write_text(
        json.dumps({
            'schema': 'natlang.rl-held-reservations/1',
            'groups': ['contract-nli:cluster-deadbeef0000'],
        }),
        encoding='utf-8',
    )
    leaking_case = {
        'id': 'ext:contract_nli:nda-audit-v1-s3:doc-1:00000000',
        'source_groups': ['contract-nli:cluster-deadbeef0000'],
        'curriculum': {'split_group': 'contract-nli:cluster-deadbeef0000'},
    }
    with pytest.raises(ValueError, match='overlap held_eval.training_exclusion_ids'):
        cn.verify_zero_held_overlap([leaking_case], held_manifest=held_manifest)


# ------------------------------------------------------------------ 5. Full real ContractNLI split, flips & ts-host replay

def _real_data_dir() -> Path:
    data_dir = cn.default_data_dir()
    if not (data_dir / 'train.json').exists():
        pytest.skip(f'ContractNLI dataset not present at {data_dir}')
    return data_dir


def test_real_contract_nli_split_dedup_sections_and_policy_flips(tmp_path: Path):
    data_dir = _real_data_dir()
    # Verify all 607 raw documents partition cleanly into 3-8 sections preserving every span verbatim.
    docs, _, meta = cn.load_contract_nli(data_dir)
    assert meta['total_raw_documents'] == 607
    for doc in docs:
        secs = cn.partition_sections(doc['text'], doc['spans'])
        assert cn.MIN_SECTIONS <= len(secs) <= cn.MAX_SECTIONS
        covered = []
        for s in secs:
            for idx in s['span_indices']:
                covered.append(idx)
                a, b = doc['spans'][idx]
                assert s['text'][a - s['char_start'] : b - s['char_start']] == doc['text'][a:b]
        assert covered == list(range(len(doc['spans'])))

    # Build pinned benchmark directory.
    out = tmp_path / 'contract_nli_audit'
    manifest = cn.build_split(out, data_dir=data_dir)

    assert (out / 'support' / 'cases.jsonl').exists()
    assert (out / 'dev' / 'cases.jsonl').exists()
    assert (out / 'confirm' / 'cases.jsonl').exists()
    assert (out / 'policies.json').exists()
    assert (out / 'split.json').exists()

    assert manifest['counts']['support'] == 25
    assert manifest['counts']['dev'] == 50
    assert manifest['counts']['confirm'] == manifest['dedup']['pure_test_clusters']
    assert manifest['counts']['confirm'] >= 100
    assert manifest['dedup']['cross_split_cluster_count'] > 0
    assert manifest['leakage_receipt']['cross_split_cluster_overlap'] == 0
    assert manifest['held_exclusion']['verified'] is True
    assert manifest['held_exclusion']['overlap_count'] == 0

    # Zero cluster overlap across emitted JSONLs.
    groups_by_split = {}
    cases_by_split = {}
    for name in ('support', 'dev', 'confirm'):
        rows = [json.loads(line) for line in (out / name / 'cases.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
        cases_by_split[name] = rows
        groups_by_split[name] = {r['curriculum']['split_group'] for r in rows}
        assert len(groups_by_split[name]) == len(rows)
        for r in rows:
            assert r['source_groups'] == [r['curriculum']['split_group']]
    assert not (groups_by_split['support'] & groups_by_split['dev'])
    assert not (groups_by_split['support'] & groups_by_split['confirm'])
    assert not (groups_by_split['dev'] & groups_by_split['confirm'])

    # Policy v1 -> v2a and v1 -> v2b deterministically flip >= 20% of confirm NDAs.
    policies = json.loads((out / 'policies.json').read_text(encoding='utf-8'))['policies']
    assert policies['v2a']['confirm_flips_from_v1']['rate'] >= 0.20
    assert policies['v2b']['confirm_flips_from_v1']['rate'] >= 0.20

    # Verify apply_policy_to_case reproduces the exact flip IDs while mutating only apply_intake_policy.nl.
    confirm_cases = cases_by_split['confirm']
    for pv in ('v2a', 'v2b'):
        actual_flipped = []
        for c in confirm_cases:
            edited = cn.apply_policy_to_case(c, pv)
            for fname in (
                'review_nda.nl',
                'review_nda/inspect_section.nl',
                'review_nda/inspect_section/touches_clause.nl',
                'review_nda/adjudicate_clause.nl',
            ):
                assert edited['semantics']['files'][fname] == c['semantics']['files'][fname]
            assert edited['semantics']['files']['review_nda/apply_intake_policy.nl'] != c['semantics']['files']['review_nda/apply_intake_policy.nl']
            if edited['semantics']['expected']['disposition'] != c['semantics']['expected']['disposition']:
                actual_flipped.append(c['id'])
        assert actual_flipped == policies[pv]['confirm_flips_from_v1']['case_ids']


def test_ts_host_verify_smoke_and_runtime_parent_blindness(tmp_path: Path):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')
    data_dir = _real_data_dir()

    out = tmp_path / 'bench'
    cn.build_split(out, data_dir=data_dir, support_size=2, dev_size=2, confirm_size=2)
    sample = out / 'confirm' / 'cases.jsonl'

    # 1. Run official scripts/rl_tasks/verify.mjs (reference + negative + alias replay).
    verify_dir = tmp_path / 'verify_out'
    proc = subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(sample), str(verify_dir), '2'],
        capture_output=True,
        text=True,
        check=True,
    )
    report = json.loads((verify_dir / 'verification.json').read_text(encoding='utf-8'))
    summary = report['summary']
    assert summary['cases'] == 2, proc.stdout + proc.stderr
    assert summary['kept'] == 2, report['failures']
    assert summary['reference_ok'] == 2
    assert summary['wrong_controls'] >= 6
    assert summary['wrong_accepted'] == 0
    assert summary['wrong_errors'] == 0
    assert summary['alias_probes'] == 2
    assert summary['alias_rejected'] == 0

    # 2. Run scripts/rl_tasks/structure_smoke.mjs to prove full 3-level Neuralese + decision + service_scopes execution.
    smoke_path = tmp_path / 'smoke.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(sample), str(smoke_path), '2'],
        capture_output=True,
        text=True,
        check=True,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] == 2
    assert smoke['summary']['accepted'] == 2
    assert smoke['summary']['failed'] == []
    for res in smoke['results']:
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls']['inspect_section'] >= cn.MIN_SECTIONS
        assert res['child_calls']['touches_clause'] == res['child_calls']['inspect_section'] * len(cn.CLAUSES)
        assert res['child_calls']['adjudicate_clause'] == len(cn.CLAUSES)
        assert res['child_calls']['apply_intake_policy'] == 1
        assert res['neuralese_refs_in_graph'] > 0

    # 3. Runtime parent blindness enforcement: root `review_nda.nl` attempting `contract.read_section` must fail!
    blindness_script = tmp_path / 'check_blindness.mjs'
    blindness_script.write_text(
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
            '  if (step++ === 0) return { calls: [["eval", { code: "return await contract.read_section({ section_id: section_ids[0] });", finish: true }]] };\n'
            '  return { calls: [["return_result", { status: "failed", reason: "contract unavailable as expected" }]] };\n'
            '};\n'
            'const run = await executeProgram(record, driver, { contextTokens: 16384, maxTurns: 4, rootSeed: 0, sourceReferenceOnly: true, runId: "blindness-test", runLabel: "blindness-test", systemPrompt: TOOLS_PROMPT });\n'
            'console.log(JSON.stringify({ status: run.outcome.status, accepted: run.outcome.accepted, toolOutputs }));\n'
        ),
        encoding='utf-8',
    )
    blind_proc = subprocess.run(
        [node, str(blindness_script), str(runtime), str(sample)],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ},
    )
    blind = json.loads(blind_proc.stdout.strip().splitlines()[-1])
    assert blind['accepted'] is not True
    combined_tool_output = '\n'.join(blind['toolOutputs'])
    assert 'contract' in combined_tool_output
    assert 'callable-scope' in combined_tool_output
    assert 'unavailable in this call' in combined_tool_output
