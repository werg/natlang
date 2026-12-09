"""Unit and live `ts-host` runtime tests for `scripts/rl_tasks/sources/strict_multidoc_neuralese.py`."""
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

from scripts.rl_tasks.common import jsonl_write, text_digest  # noqa: E402
from scripts.rl_tasks.sources import strict_multidoc_neuralese as smn  # noqa: E402


# ------------------------------------------------------------------ test helpers

def _node_binary() -> str | None:
    dev_root = Path.home() / '.local' / 'share' / 'natlang-dev'
    if dev_root.exists():
        candidates = sorted(dev_root.glob('node-v24*/bin/node'))
        if candidates:
            return str(candidates[-1])
    return shutil.which('node')


def _ts_host_runtime_dir() -> Path | None:
    for base in (REPO_ROOT, Path.home() / 'natlang'):
        candidate = base / 'ts-host'
        if (candidate / 'dist' / 'teacher' / 'curriculum.js').exists():
            return candidate
    return None


def _has_real_hf_cache() -> bool:
    cache = smn.default_hf_cache_dir()
    return all(
        (cache / slug).exists()
        for slug in ('bdsaglam___musique', 'ucinlp___drop', 'emozilla___quality')
    )


def _fixture_musique_record(
    item_id: str,
    *,
    hops: int = 3,
    split: str = 'train',
    answer: str = 'KaDeWe',
    aliases: list[str] | None = None,
) -> dict:
    paras = []
    for idx in range(20):
        paras.append({
            'idx': idx,
            'title': f'Distractor Topic {idx}',
            'text': f'Background encyclopedia paragraph number {idx} about unrelated region {idx}.',
            'is_supporting': False,
        })
    supp_specs = [
        (2, 'The Vegetative Sculpture I', 'The Vegetative Sculpture I was created by sculptor Bernhard Heiliger in 1955.'),
        (7, 'Bernhard Heiliger', 'Bernhard Heiliger lived and died in Berlin in 1995.'),
        (13, 'Berlin Retail Landmarks', f'{answer} is the flagship department store operating in Berlin since 1907.'),
        (17, 'KaDeWe Group', f'{answer} sits on Tauentzienstrasse in western Berlin.'),
    ][:hops]
    decomp = []
    step_questions = [
        ('The Vegetative Sculpture I was made by whom?', 'Bernhard Heiliger'),
        ('What city did #1 live when he died?', 'Berlin'),
        ('What major department store operates in #2?', answer),
        ('What street is #3 located on?', 'Tauentzienstrasse'),
    ][:hops]
    final_ans = step_questions[-1][1]
    raw_parts = [p for p in item_id.split('__', 1)[1].split('_') if p.isdigit()] if '__' in item_id else []
    for s_idx, ((p_idx, title, text), (sq, sa)) in enumerate(zip(supp_specs, step_questions)):
        paras[p_idx] = {'idx': p_idx, 'title': title, 'text': text, 'is_supporting': True}
        seed_id = raw_parts[s_idx] if s_idx < len(raw_parts) else str(910000 + s_idx * 17)
        decomp.append({
            'id': seed_id,
            'question': sq,
            'answer': sa,
            'paragraph_support_idx': p_idx,
        })
    q = f'Fixture {hops}-hop question for {item_id}?'
    q_hash = text_digest(q.lower())[:16]
    seeds = [d['id'] for d in decomp]
    return {
        'dataset': 'musique',
        'upstream': smn.UPSTREAM_MUSIQUE,
        'license': smn.LICENSE_MUSIQUE,
        'upstream_split': split,
        'id': item_id,
        'unit': item_id,
        'question': q,
        'answer': final_ans,
        'aliases': list(aliases or ()),
        'paragraphs': paras,
        'decomposition': decomp,
        'hops': hops,
        'is_linear_chain': True,
        'seeds': seeds,
        'q_hash': q_hash,
        'passage_hashes': [],
        'source_groups': sorted({
            f'musique:{item_id}',
            f'ext-unit:musique:{item_id}',
            *(f'musique:seed:{s}' for s in seeds),
            f'strict-multidoc:musique-q:{q_hash}',
        }),
    }


def _fixture_drop_record(
    query_id: str,
    *,
    section_id: str = 'history_fixture_1',
    split: str = 'train',
    answer: int | str = 14,
    answer_kind: str = 'number',
) -> dict:
    passage = '\n\n'.join(
        f'Paragraph {i} ({section_id}): In year {1900 + i}, the regional census recorded {10 + i} bridges, '
        f'{20 + i} river crossings, and {30 + i} railway stations across district {i}. '
        f'Historians documented trade volumes and municipal expenditures throughout the decade.'
        for i in range(1, 7)
    )
    question = f'How many total bridges were recorded across the listed districts ({query_id})?'
    p_hash = text_digest(smn._norm_key(passage))[:16]
    q_hash = text_digest(smn._norm_key(question))[:16]
    unit = f'drop-passage:{section_id}'
    return {
        'dataset': 'drop',
        'upstream': smn.UPSTREAM_DROP,
        'license': smn.LICENSE_DROP,
        'upstream_split': split,
        'id': query_id,
        'section_id': section_id,
        'unit': unit,
        'question': question,
        'passage': passage,
        'answer': answer,
        'answer_kind': answer_kind,
        'aliases': ['Fourteen District'] if answer_kind != 'number' else [],
        'q_hash': q_hash,
        'passage_hashes': [p_hash],
        'source_groups': sorted({
            unit,
            f'ext-unit:drop:{unit}',
            f'strict-multidoc:drop-passage:{p_hash}',
            f'strict-multidoc:drop-q:{q_hash}',
        }),
    }


def _fixture_quality_record(article_tag: str = 'story-1', *, split: str = 'train', answer: str = 'B') -> dict:
    article = '\n\n'.join(
        f'Chapter {i} ({article_tag}): The orbital crew inspected module {i} after the solar flare. '
        + ('Detailed telemetry logs confirmed that the primary thermal regulator stayed stable. ' * 25)
        for i in range(1, 13)
    )
    question = f'Why did the orbital crew delay departure in {article_tag}?'
    raw_hash = text_digest(article)[:16]
    norm_hash = text_digest(smn._norm_key(article))[:16]
    q_hash = text_digest(smn._norm_key(question))[:16]
    unit = f'quality-article:{raw_hash}'
    return {
        'dataset': 'quality',
        'upstream': smn.UPSTREAM_QUALITY,
        'license': smn.LICENSE_QUALITY,
        'upstream_split': split,
        'id': f'{unit}:{text_digest(question)[:10]}',
        'unit': unit,
        'question': question,
        'article': article,
        'options': {
            'A': 'Fuel reserves ran dry.',
            'B': 'They had to verify the thermal regulator after the solar flare.',
            'C': 'The docking hatch jammed permanently.',
            'D': 'Ground control canceled the mission.',
        },
        'answer': answer,
        'hard': True,
        'aliases': [],
        'q_hash': q_hash,
        'passage_hashes': [raw_hash, norm_hash],
        'source_groups': sorted({
            unit,
            f'ext-unit:quality:{unit}',
            f'ext-unit:composed:{unit}',
            f'strict-multidoc:quality-article:{norm_hash}',
            f'strict-multidoc:quality-q:{q_hash}',
        }),
    }


# ------------------------------------------------------------------ 1. Registry & strict handle schema

def test_registered_in_sources():
    sources_text = (REPO_ROOT / 'scripts' / 'rl_tasks' / 'SOURCES').read_text(encoding='utf-8')
    entries = {
        line.split()[0]: line.split()[1]
        for line in sources_text.splitlines()
        if line.strip() and not line.strip().startswith('#')
    }
    assert entries.get('strict-multidoc-neuralese') == 'strict_multidoc_neuralese:cases'


def test_fanin_mode_strict_handle_and_blind_parent_across_all_three_datasets():
    m_rec = _fixture_musique_record('2hop__910000_910017', hops=2, answer='Berlin', aliases=['West Berlin'])
    d_num = _fixture_drop_record('drop-q-num', section_id='sec_num', answer=14, answer_kind='number')
    d_str = _fixture_drop_record('drop-q-str', section_id='sec_str', answer='River District', answer_kind='span')
    q_rec = _fixture_quality_record('story-alpha', answer='B')

    m_case = smn.make_fanin_case(m_rec, answer_pool=['Paris', 'Tokyo', 'Madrid'])
    d_num_case = smn.make_fanin_case(d_num, answer_pool=[7, 29, 42])
    d_str_case = smn.make_fanin_case(d_str, answer_pool=['Harbor Ward', 'Mountain Valley'])
    q_case = smn.make_fanin_case(q_rec, answer_pool=smn.LETTERS)

    for case, secret_snippet in (
        (m_case, 'Bernhard Heiliger'),
        (d_num_case, 'railway stations'),
        (d_str_case, 'railway stations'),
        (q_case, 'primary thermal regulator stayed stable'),
    ):
        sem = case['semantics']
        files = sem['files']
        # Parent blindness: doc_chunk service is strictly scoped ONLY to inspect_chunk.nl.
        assert sem['service_scopes'] == {'doc_chunk': ['answer_multidoc_fanin/inspect_chunk.nl']}
        assert 'doc_chunk' in sem['services']
        assert secret_snippet not in json.dumps(sem['inputs'])
        chunk_ids = sem['inputs']['chunk_ids']
        assert smn.MIN_CHUNKS <= len(chunk_ids) <= smn.MAX_CHUNKS

        # Neuralese<string> compressed semantic digest contract (never dummy empty JSON handles).
        root_nl = files['answer_multidoc_fanin.nl']
        inspect_nl = files['answer_multidoc_fanin/inspect_chunk.nl']
        synth_key = 'answer_multidoc_fanin/synthesize_choice.nl' if 'answer_multidoc_fanin/synthesize_choice.nl' in files else 'answer_multidoc_fanin/synthesize_answer.nl'
        synth_nl = files[synth_key]
        assert 'returns: "Neuralese<string>"' in inspect_nl
        assert 'budget: { maxTurns: 4 }' in inspect_nl
        assert 'doc_chunk.read(chunk_id)' in inspect_nl
        assert 'evidence: "Neuralese<string>[]"' in synth_nl
        assert 'read(' not in root_nl

        # Non-empty wrong controls & valid reference.
        checks = case['curriculum']['external']['checks']
        assert len(checks['wrong_answers']) >= 2
        assert case['curriculum']['reference']['root'] == [['return_result', {'status': 'success', 'value': sem['expected']}]]

    assert 'readout: decision' in q_case['semantics']['files']['answer_multidoc_fanin/synthesize_choice.nl']
    assert q_case['semantics']['oracle'] == 'exact'
    assert d_num_case['semantics']['oracle'] == 'normalized'
    assert d_num_case['semantics']['expected'] == 14
    assert m_case['semantics']['oracle']['level'] == 'span'
    assert 'West Berlin' in m_case['semantics']['oracle']['alternates']


@pytest.mark.parametrize('n_hops', [2, 3, 4])
def test_sequential_hop_chain_strict_isolation_and_strict_handles(n_hops: int):
    rec = _fixture_musique_record(f'{n_hops}hop1__910000_910017', hops=n_hops, answer='KaDeWe')
    case = smn.make_sequential_hop_case(rec, answer_pool=['Harrods', 'Macy', 'Selfridges'])

    sem = case['semantics']
    files = sem['files']
    expected_scopes = {f'hop_{h}': [f'solve_hop_chain/inspect_hop_{h}.nl'] for h in range(1, n_hops + 1)}
    assert sem['service_scopes'] == expected_scopes
    assert set(sem['services'].keys()) == set(expected_scopes.keys())

    # Blind parent and finalize_answer never see paragraph text in inputs or call read() on handles.
    assert set(sem['inputs'].keys()) == {'question', 'hop_questions'}
    assert len(sem['inputs']['hop_questions']) == n_hops
    assert 'Bernhard Heiliger' not in json.dumps(sem['inputs'])
    assert 'Distractor Topic' not in json.dumps(sem['inputs'])
    assert 'read(' not in files['solve_hop_chain.nl']

    # Verify disjoint paragraph buckets (no paragraph appears in more than one hop service).
    buckets = smn.build_hop_buckets(rec, seed=20261204)
    seen_orig: set[int] = set()
    for b in buckets:
        assert 3 <= len(b['paragraphs']) <= 4  # 1 supporting + 2-3 distractors
        assert b['supporting_orig_idx'] in b['orig_indices']
        assert not (seen_orig & set(b['orig_indices']))
        seen_orig.update(b['orig_indices'])

    # Verify Neuralese<string> semantic bridge digests across all stages.
    for h in range(1, n_hops + 1):
        stage_nl = files[f'solve_hop_chain/inspect_hop_{h}.nl']
        assert 'returns: "Neuralese<string>"' in stage_nl
        assert 'budget: { maxTurns: 4 }' in stage_nl
        assert f'hop_{h}.read_bucket()' in stage_nl
        if h >= 2:
            assert 'prev_state: "Neuralese<string>"' in stage_nl

    final_nl = files['solve_hop_chain/finalize_answer.nl']
    assert 'final_state: "Neuralese<string>"' in final_nl
    assert 'returns: "string"' in final_nl


@pytest.mark.parametrize('n_hops', [2, 3, 4])
def test_sequential_hop_workers_never_receive_full_question_while_finalize_does(n_hops: int):
    """Regression test for 3-hop & 4-hop question-leak collapse:
    inspect_hop_1..inspect_hop_N must NOT declare or receive `question`, while root `solve_hop_chain`
    and final `finalize_answer` DO declare and receive `question`."""
    rec = _fixture_musique_record(f'{n_hops}hop1__910000_910017', hops=n_hops, answer='KaDeWe')
    case = smn.make_sequential_hop_case(rec, answer_pool=['Harrods', 'Macy', 'Selfridges'])
    files = case['semantics']['files']

    root_nl = files['solve_hop_chain.nl']
    root_header = root_nl.split('---', 2)[1]
    assert 'question: "string"' in root_header
    assert 'hop_questions: "string[]"' in root_header
    assert 'inspect_hop_1(hop_questions[0])' in root_nl
    assert 'inspect_hop_1(question' not in root_nl
    for h in range(2, n_hops + 1):
        assert f'inspect_hop_{h}(hop_questions[{h - 1}], s{h - 1})' in root_nl
        assert f'inspect_hop_{h}(question' not in root_nl
    assert f'finalize_answer(question, s{n_hops})' in root_nl

    # Smoke spec must match the exact non-leaking call arity.
    smoke_code = case['curriculum']['external']['structure']['smoke']['root'][0][1]['code']
    assert 'inspect_hop_1(hop_questions[0])' in smoke_code
    assert 'inspect_hop_1(question' not in smoke_code
    for h in range(2, n_hops + 1):
        assert f'inspect_hop_{h}(hop_questions[{h - 1}], s{h - 1})' in smoke_code
        assert f'inspect_hop_{h}(question' not in smoke_code
    assert f'finalize_answer(question, s{n_hops})' in smoke_code

    # Intermediate workers inspect_hop_1..N MUST NOT declare `question` in their args header.
    for h in range(1, n_hops + 1):
        stage_nl = files[f'solve_hop_chain/inspect_hop_{h}.nl']
        header, body = stage_nl.split('---', 2)[1], stage_nl.split('---', 2)[2]
        assert 'hop_question: "string"' in header
        assert 'question: "string"' not in header.replace('hop_question: "string"', '')
        if h == 1:
            assert 'prev_state:' not in header
        else:
            assert 'prev_state: "Neuralese<string>"' in header
            assert '#1/#2/#3' in body
        assert 'ONLY' in body and 'hop_question' in body
        assert 'later hops' in body
        assert 'blocked' in body

    # Final consumer MUST keep `question` and `final_state`.
    final_nl = files['solve_hop_chain/finalize_answer.nl']
    final_header = final_nl.split('---', 2)[1]
    assert 'question: "string"' in final_header
    assert 'final_state: "Neuralese<string>"' in final_header


def test_no_dummy_empty_json_handles_in_multidoc_or_hop_chain():
    """Regression test: inspect_chunk and inspect_hop_h must return Neuralese<string> digests,
    never empty `{ inspected: true }` / `{ done: true }` dummy JSON handles that drop all facts."""
    forbidden_tokens = (
        'ChunkEvidence',
        'Hop1State',
        'Hop2State',
        'Hop3State',
        'Hop4State',
        'inspected: true',
        'inspected: boolean',
        'done: true',
        'done: boolean',
        'never leak',
        'ZERO bridge entity',
    )
    all_cases = [
        smn.make_fanin_case(_fixture_musique_record('2hop__910000_910017', hops=2, answer='Berlin'), answer_pool=['Paris', 'Tokyo']),
        smn.make_fanin_case(_fixture_drop_record('drop-reg-num', answer=14, answer_kind='number'), answer_pool=[5, 9]),
        smn.make_fanin_case(_fixture_drop_record('drop-reg-str', answer='River District', answer_kind='span'), answer_pool=['Harbor', 'Valley']),
        smn.make_fanin_case(_fixture_quality_record('story-reg', answer='B'), answer_pool=smn.LETTERS),
        *(
            smn.make_sequential_hop_case(
                _fixture_musique_record(f'{h}hop1__910000_910017', hops=h, answer='KaDeWe'),
                answer_pool=['Harrods', 'Macy'],
            )
            for h in (2, 3, 4)
        ),
    ]
    for case in all_cases:
        sem = case['semantics']
        files = sem['files']
        meta = case['curriculum']['external']['strict_multidoc_neuralese']
        assert meta['parent_blind'] is True
        assert meta['bottleneck_mode'] == 'neuralese_digest'
        assert case['curriculum']['external']['structure']['typed_neuralese'] is False
        for fname, content in files.items():
            for bad in forbidden_tokens:
                assert bad not in content, f'found forbidden dummy-handle token {bad!r} in {fname}'
        if meta['mode'] == 'strict_multidoc_fanin':
            assert 'returns: "Neuralese<string>"' in files['answer_multidoc_fanin/inspect_chunk.nl']
        else:
            for h in range(1, meta['n_hops'] + 1):
                assert 'returns: "Neuralese<string>"' in files[f'solve_hop_chain/inspect_hop_{h}.nl']


# ------------------------------------------------------------------ 2. Held-set exclusion & zero overlap

def test_held_exclusion_filters_id_group_and_content_hash_and_fails_closed(tmp_path: Path):
    m1 = _fixture_musique_record('2hop__900001_900002', hops=2, answer='Alpha City')
    m2 = _fixture_musique_record('3hop1__900003_900004_900005', hops=3, answer='Beta Harbor')
    d1 = _fixture_drop_record('drop-held-1', section_id='sec_held_1', answer=19, answer_kind='number')
    d2 = _fixture_drop_record('drop-clean-2', section_id='sec_clean_2', answer=31, answer_kind='number')
    q1 = _fixture_quality_record('held-story', answer='C')
    q2 = _fixture_quality_record('clean-story', answer='A')

    # Pin a synthetic held manifest containing m1's group, d1's passage, and q1's question.
    held_cases_path = tmp_path / 'held_cases.jsonl'
    held_rows = [
        {
            'id': 'held:musique:blocked',
            'source_groups': [f'musique:seed:{m1["seeds"][0]}'],
            'curriculum': {'split_group': 'held:m1'},
            'semantics': {'inputs': {'question': 'Unrelated held question?'}},
        },
        {
            'id': 'held:drop:blocked',
            'source_groups': ['unrelated:drop-group'],
            'curriculum': {'split_group': 'held:d1'},
            'semantics': {'inputs': {'question': 'Other Q', 'passage': d1['passage']}},
        },
        {
            'id': 'held:quality:blocked',
            'source_groups': ['unrelated:quality-group'],
            'curriculum': {'split_group': 'held:q1'},
            'semantics': {'inputs': {'question': q1['question'], 'article': 'Different text'}},
        },
    ]
    jsonl_write(held_cases_path, held_rows)
    held_manifest = tmp_path / 'held_manifest.json'
    held_manifest.write_text(
        json.dumps({
            'schema': 'natlang.rl-held-eval-manifest/1',
            'tasks': [{'id': r['id'], 'split_group': r['curriculum']['split_group']} for r in held_rows],
            'excluded_split_groups': [r['curriculum']['split_group'] for r in held_rows],
            'cases': {'path': 'held_cases.jsonl', 'rows': len(held_rows)},
        }),
        encoding='utf-8',
    )

    built = smn.build_cases_from_records(
        musique_records=[m1, m2],
        drop_records=[d1, d2],
        quality_records=[q1, q2],
        modes=('strict_multidoc_fanin', 'strict_sequential_hop_chain'),
        max_per_mode=10,
        seed=20261204,
        enforce_held_exclusion=True,
        held_manifest=held_manifest,
        protected_musique_path=tmp_path / 'no_prot.txt',
    )
    # m1, d1, q1 must ALL be filtered out!
    emitted_upstream_ids = [c['curriculum']['external']['upstream_id'] for c in built]
    assert all(m1['id'] not in uid for uid in emitted_upstream_ids)
    assert all(d1['id'] not in uid for uid in emitted_upstream_ids)
    assert all(q1['id'] not in uid for uid in emitted_upstream_ids)
    assert any(m2['id'] in uid for uid in emitted_upstream_ids)
    assert any(d2['id'] in uid for uid in emitted_upstream_ids)
    assert any(q2['id'] in uid for uid in emitted_upstream_ids)

    receipt = smn.verify_zero_held_overlap(
        built,
        held_manifest=held_manifest,
        protected_musique_path=tmp_path / 'no_prot.txt',
    )
    assert receipt['verified'] is True
    assert receipt['overlap_count'] == 0
    assert receipt['content_hash_overlap_count'] == 0

    # Fail-closed check: passing a colliding case directly MUST raise ValueError.
    leaked_case = smn.make_fanin_case(d1, answer_pool=[5, 9])
    with pytest.raises(ValueError, match='overlap held sets'):
        smn.verify_zero_held_overlap(
            [leaked_case],
            held_manifest=held_manifest,
            protected_musique_path=tmp_path / 'no_prot.txt',
        )


# ------------------------------------------------------------------ 3. Live ts-host runtime verification


def test_live_ts_host_fixture_verify_smoke_isolation_and_digest_delivery(tmp_path: Path):
    """Always-run live ts-host verification (no HF cache required) covering verify.mjs, structure_smoke.mjs,
    runtime service_scopes isolation, and actual Neuralese<string> digest delivery to blind consumers."""
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    cases = [
        smn.make_fanin_case(_fixture_musique_record('2hop__910000_910017', hops=2, answer='Berlin', aliases=['West Berlin']), answer_pool=['Paris', 'Tokyo', 'Madrid']),
        smn.make_fanin_case(_fixture_drop_record('drop-live-num', section_id='sec_live_num', answer=14, answer_kind='number'), answer_pool=[7, 29, 42]),
        smn.make_fanin_case(_fixture_quality_record('story-live', answer='B'), answer_pool=smn.LETTERS),
        smn.make_sequential_hop_case(_fixture_musique_record('2hop1__920001_920002', hops=2, answer='Berlin'), answer_pool=['Paris', 'Tokyo', 'Madrid']),
        smn.make_sequential_hop_case(_fixture_musique_record('3hop1__920003_920004_920005', hops=3, answer='KaDeWe'), answer_pool=['Harrods', 'Macy', 'Selfridges']),
        smn.make_sequential_hop_case(_fixture_musique_record('4hop1__920006_920007_920008_920009', hops=4, answer='KaDeWe'), answer_pool=['Harrods', 'Macy', 'Selfridges']),
    ]
    raw_cases = tmp_path / 'fixture_cases.jsonl'
    jsonl_write(raw_cases, cases)

    # 1. Official verify.mjs qualification.
    verify_dir = tmp_path / 'verified'
    v_proc = subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(raw_cases), str(verify_dir), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    v_report = json.loads((verify_dir / 'verification.json').read_text(encoding='utf-8'))
    v_sum = v_report['summary']
    assert v_sum['cases'] == len(cases), v_proc.stdout + v_proc.stderr
    assert v_sum['kept'] == len(cases), v_report['failures']
    assert v_sum['reference_ok'] == len(cases)
    assert v_sum['wrong_accepted'] == 0
    assert v_sum['wrong_errors'] == 0

    # 2. Official structure_smoke.mjs: execute full multi-chunk fan-in & multi-hop sequential Neuralese<string> graphs.
    smoke_path = tmp_path / 'smoke.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(raw_cases), str(smoke_path), '2'],
        capture_output=True,
        text=True,
        check=True,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] == len(cases)
    assert smoke['summary']['accepted'] == len(cases), smoke['summary']['failed']
    assert smoke['summary']['failed'] == []
    for res in smoke['results']:
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['neuralese_refs_in_graph'] > 0

    # 3. Runtime isolation + end-to-end Neuralese<string> digest delivery into BOTH fan-in and sequential-hop consumers.
    quality_file = tmp_path / 'quality.json'
    seq_file = tmp_path / 'seq.json'
    quality_file.write_text(json.dumps(cases[2]), encoding='utf-8')
    seq_file.write_text(json.dumps(cases[3]), encoding='utf-8')
    probe = tmp_path / 'probe_live.mjs'
    probe.write_text(
        (
            'import fs from "node:fs";\n'
            'const [runtime, qualityPath, seqPath] = process.argv.slice(2);\n'
            'const { executeProgram } = await import(runtime + "/dist/teacher/collector.js");\n'
            'const { callName } = await import(runtime + "/dist/teacher/curriculum.js");\n'
            'const { TOOLS_PROMPT } = await import(runtime + "/dist/native/prompt.js");\n'
            'const { createTeacherTextNeuralese } = await import(runtime + "/dist/model/teacher-text-neuralese.js");\n'
            'const qualityRec = JSON.parse(fs.readFileSync(qualityPath, "utf8"));\n'
            'const seqRec = JSON.parse(fs.readFileSync(seqPath, "utf8"));\n'
            'const flatMsgs = msgs => (msgs ?? []).map(m => typeof m?.content === "string" ? m.content : Array.isArray(m?.content) ? m.content.map(p => p?.text ?? "").join("") : "").join("\\n");\n'
            '\n'
            'async function probeRootLeak(record, code) {\n'
            '  let step = 0;\n'
            '  const tools = [];\n'
            '  const driver = async req => {\n'
            '    for (const m of req.messages) if (m.role === "tool") tools.push(String(m.content));\n'
            '    if (step++ === 0) return { calls: [["eval", { code, finish: true }]] };\n'
            '    return { calls: [["return_result", { status: "failed", reason: "blocked" }]] };\n'
            '  };\n'
            '  const run = await executeProgram(record, driver, { contextTokens: 16384, maxTurns: 4, rootSeed: 0, sourceReferenceOnly: true, runId: "iso-root", runLabel: "iso-root", systemPrompt: TOOLS_PROMPT });\n'
            '  return { accepted: run.outcome.accepted, tools };\n'
            '}\n'
            '\n'
            'async function probeQualityDigest(record) {\n'
            '  const transport = createTeacherTextNeuralese();\n'
            '  let choicePrompt = "";\n'
            '  const driver = async req => {\n'
            '    const name = callName(req.messages);\n'
            '    if (name === "answer_multidoc_fanin") {\n'
            '      return { calls: [["eval", { code: "const ev = await Promise.all(chunk_ids.map(id => inspect_chunk(id, question, options))); return (await decide(synthesize_choice, question, options, ev)).value;", finish: true }]] };\n'
            '    }\n'
            '    if (name === "inspect_chunk") {\n'
            '      return { calls: [["return_result", { status: "success", value: "CHUNK_CLUE_THERMAL_REGULATOR_8821" }]] };\n'
            '    }\n'
            '    if (name === "synthesize_choice") {\n'
            '      choicePrompt = flatMsgs(req.messages);\n'
            '      if (Array.isArray(req.tools) && req.tools.length === 0) return { text: JSON.stringify(record.semantics.expected), calls: [] };\n'
            '      return { calls: [["return_result", { status: "success", value: record.semantics.expected }]] };\n'
            '    }\n'
            '    return { calls: [["return_result", { status: "failed", reason: "unexpected " + name }]] };\n'
            '  };\n'
            '  const wrapped = transport.wrap(driver);\n'
            '  wrapped.decide = async req => {\n'
            '    const pieces = [];\n'
            '    for (const m of req.messages ?? []) {\n'
            '      if (typeof m?.content === "string") pieces.push(m.content);\n'
            '      else if (Array.isArray(m?.content)) {\n'
            '        for (const p of m.content) {\n'
            '          if (typeof p?.text === "string") pieces.push(p.text);\n'
            '          else if (p?.type === "teacher_text" && typeof p?.id === "string") {\n'
            '            const blk = transport.runtime.teacherText.get(p.id);\n'
            '            if (blk) pieces.push(blk.body);\n'
            '          }\n'
            '        }\n'
            '      }\n'
            '    }\n'
            '    choicePrompt = pieces.join("\\n");\n'
            '    const target = JSON.stringify(record.semantics.expected);\n'
            '    return { log_probs: (req.options ?? []).map(o => (typeof o === "string" ? o : JSON.stringify(o)) === target || String(o) === String(record.semantics.expected) ? 0 : -20) };\n'
            '  };\n'
            '  const run = await executeProgram(record, wrapped, { contextTokens: 16384, maxTurns: 12, rootSeed: 0, runId: "q-digest", runLabel: "q-digest", systemPrompt: TOOLS_PROMPT, neuralese: transport.runtime });\n'
            '  return { accepted: run.outcome.accepted, delivered: choicePrompt.includes("CHUNK_CLUE_THERMAL_REGULATOR_8821") };\n'
            '}\n'
            '\n'
            'async function probeSeqHopDigest(record) {\n'
            '  const transport = createTeacherTextNeuralese();\n'
            '  let hop1Prompt = "", hop2Prompt = "", finalPrompt = "";\n'
            '  const driver = async req => {\n'
            '    const name = callName(req.messages);\n'
            '    if (name === "solve_hop_chain") {\n'
            '      return { calls: [["eval", { code: "const s1 = await inspect_hop_1(hop_questions[0]); const s2 = await inspect_hop_2(hop_questions[1], s1); return await finalize_answer(question, s2);", finish: true }]] };\n'
            '    }\n'
            '    if (name === "inspect_hop_1") {\n'
            '      hop1Prompt = flatMsgs(req.messages);\n'
            '      return { calls: [["return_result", { status: "success", value: "BRIDGE_HOP1_HEILIGER_3194" }]] };\n'
            '    }\n'
            '    if (name === "inspect_hop_2") {\n'
            '      hop2Prompt = flatMsgs(req.messages);\n'
            '      return { calls: [["return_result", { status: "success", value: "BRIDGE_HOP2_BERLIN_6207" }]] };\n'
            '    }\n'
            '    if (name === "finalize_answer") {\n'
            '      finalPrompt = flatMsgs(req.messages);\n'
            '      return { calls: [["return_result", { status: "success", value: record.semantics.expected }]] };\n'
            '    }\n'
            '    return { calls: [["return_result", { status: "failed", reason: "unexpected " + name }]] };\n'
            '  };\n'
            '  const run = await executeProgram(record, transport.wrap(driver), { contextTokens: 16384, maxTurns: 12, rootSeed: 0, runId: "seq-digest", runLabel: "seq-digest", systemPrompt: TOOLS_PROMPT, neuralese: transport.runtime });\n'
            '  const fullQ = record.semantics.inputs.question;\n'
            '  return {\n'
            '    accepted: run.outcome.accepted,\n'
            '    hop1DeliveredToHop2: hop2Prompt.includes("BRIDGE_HOP1_HEILIGER_3194"),\n'
            '    hop2DeliveredToFinal: finalPrompt.includes("BRIDGE_HOP2_BERLIN_6207"),\n'
            '    hop1HasFullQuestion: hop1Prompt.includes(fullQ),\n'
            '    hop2HasFullQuestion: hop2Prompt.includes(fullQ),\n'
            '    finalHasFullQuestion: finalPrompt.includes(fullQ),\n'
            '  };\n'
            '}\n'
            '\n'
            'const qualityLeak = await probeRootLeak(qualityRec, "return await doc_chunk.read(chunk_ids[0]);");\n'
            'const seqLeak = await probeRootLeak(seqRec, "return JSON.stringify(await hop_1.read_bucket());");\n'
            'const qDigest = await probeQualityDigest(qualityRec);\n'
            'const seqDigest = await probeSeqHopDigest(seqRec);\n'
            'console.log(JSON.stringify({ qualityLeak, seqLeak, qDigest, seqDigest }));\n'
        ),
        encoding='utf-8',
    )
    proc = subprocess.run([node, str(probe), str(runtime), str(quality_file), str(seq_file)], capture_output=True, text=True, check=True)
    res = json.loads(proc.stdout.strip().splitlines()[-1])

    assert res['qualityLeak']['accepted'] is not True
    assert 'doc_chunk' in '\n'.join(res['qualityLeak']['tools']) and 'unavailable in this call' in '\n'.join(res['qualityLeak']['tools'])
    assert res['seqLeak']['accepted'] is not True
    assert 'hop_1' in '\n'.join(res['seqLeak']['tools']) and 'unavailable in this call' in '\n'.join(res['seqLeak']['tools'])
    assert res['qDigest']['accepted'] is True and res['qDigest']['delivered'] is True
    assert res['seqDigest']['accepted'] is True
    assert res['seqDigest']['hop1DeliveredToHop2'] is True
    assert res['seqDigest']['hop2DeliveredToFinal'] is True
    assert res['seqDigest']['hop1HasFullQuestion'] is False
    assert res['seqDigest']['hop2HasFullQuestion'] is False
    assert res['seqDigest']['finalHasFullQuestion'] is True


def test_live_ts_host_verify_smoke_and_blindness_both_modes(tmp_path: Path):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')
    if not _has_real_hf_cache():
        pytest.skip('Cached HuggingFace datasets unavailable')

    out_dir = tmp_path / 'real_sample'
    rc = smn.main([
        '--out', str(out_dir),
        '--datasets', 'musique,drop,quality',
        '--modes', 'strict_multidoc_fanin,strict_sequential_hop_chain',
        '--max-per-mode', '6',
        '--seed', '20261204',
    ])
    assert rc == 0

    summary = json.loads((out_dir / 'summary.json').read_text(encoding='utf-8'))
    assert summary['cases'] == 12
    assert summary['by_mode'] == {'strict_multidoc_fanin': 6, 'strict_sequential_hop_chain': 6}
    assert summary['by_dataset']['musique'] >= 8
    assert summary['by_dataset']['drop'] == 2
    assert summary['by_dataset']['quality'] == 2
    assert set(summary['by_hops'].keys()) == {'2', '3', '4'}
    assert summary['held_exclusion']['verified'] is True
    assert summary['held_exclusion']['overlap_count'] == 0
    assert summary['held_exclusion']['content_hash_overlap_count'] == 0

    raw_cases = out_dir / 'raw-cases.jsonl'

    # 1. Official verify.mjs qualification: 100% kept, 0 wrong accepted, 0 wrong errors.
    verify_dir = tmp_path / 'verified'
    v_proc = subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(raw_cases), str(verify_dir), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    v_report = json.loads((verify_dir / 'verification.json').read_text(encoding='utf-8'))
    v_sum = v_report['summary']
    assert v_sum['cases'] == 12, v_proc.stdout + v_proc.stderr
    assert v_sum['kept'] == 12, v_report['failures']
    assert v_sum['reference_ok'] == 12
    assert v_sum['wrong_controls'] >= 36
    assert v_sum['wrong_accepted'] == 0
    assert v_sum['wrong_errors'] == 0
    assert v_sum['alias_rejected'] == 0

    # 2. Live structure_smoke.mjs: execute full multi-chunk fan-in & multi-hop sequential Neuralese call graphs.
    smoke_path = tmp_path / 'smoke.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(raw_cases), str(smoke_path), '2'],
        capture_output=True,
        text=True,
        check=True,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] >= 6
    assert smoke['summary']['accepted'] == smoke['summary']['runs'], smoke['summary']['failed']
    assert smoke['summary']['failed'] == []
    for res in smoke['results']:
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['neuralese_refs_in_graph'] > 0
        if 'fanin' in res['key']:
            assert smn.MIN_CHUNKS <= res['child_calls']['inspect_chunk'] <= smn.MAX_CHUNKS
            assert ('synthesize_answer' in res['child_calls']) or ('synthesize_choice' in res['child_calls'])
        else:
            assert res['child_calls']['inspect_hop_1'] == 1
            assert res['child_calls']['inspect_hop_2'] == 1
            assert res['child_calls']['finalize_answer'] == 1

    # 3. Runtime service_scopes isolation enforcement in ts-host:
    #    (a) Mode 1 blind parent CANNOT call `doc_chunk.read`
    #    (b) Mode 2 blind parent CANNOT call `hop_1.read_bucket`
    #    (c) Mode 2 stage-2 child (`inspect_hop_2`) CANNOT call `hop_1.read_bucket` (strict cross-hop isolation!)
    rows = [json.loads(line) for line in raw_cases.read_text(encoding='utf-8').splitlines() if line.strip()]
    fanin_row = next(r for r in rows if r['curriculum']['external']['strict_multidoc_neuralese']['mode'] == 'strict_multidoc_fanin')
    seq_row = next(r for r in rows if r['curriculum']['external']['strict_multidoc_neuralese']['mode'] == 'strict_sequential_hop_chain')
    fanin_file = tmp_path / 'fanin_one.json'
    seq_file = tmp_path / 'seq_one.json'
    fanin_file.write_text(json.dumps(fanin_row), encoding='utf-8')
    seq_file.write_text(json.dumps(seq_row), encoding='utf-8')

    isolation_script = tmp_path / 'check_isolation.mjs'
    isolation_script.write_text(
        (
            'import fs from "node:fs";\n'
            'const [runtime, faninPath, seqPath] = process.argv.slice(2);\n'
            'const { executeProgram } = await import(runtime + "/dist/teacher/collector.js");\n'
            'const { callName } = await import(runtime + "/dist/teacher/curriculum.js");\n'
            'const { TOOLS_PROMPT } = await import(runtime + "/dist/native/prompt.js");\n'
            'const { createTeacherTextNeuralese } = await import(runtime + "/dist/model/teacher-text-neuralese.js");\n'
            'const faninRecord = JSON.parse(fs.readFileSync(faninPath, "utf8"));\n'
            'const seqRecord = JSON.parse(fs.readFileSync(seqPath, "utf8"));\n'
            '\n'
            'async function probeRootLeak(record, code) {\n'
            '  let step = 0;\n'
            '  const tools = [];\n'
            '  const driver = async req => {\n'
            '    for (const m of req.messages) if (m.role === "tool") tools.push(String(m.content));\n'
            '    if (step++ === 0) return { calls: [["eval", { code, finish: true }]] };\n'
            '    return { calls: [["return_result", { status: "failed", reason: "blocked" }]] };\n'
            '  };\n'
            '  const run = await executeProgram(record, driver, { contextTokens: 16384, maxTurns: 4, rootSeed: 0, sourceReferenceOnly: true, runId: "iso-root", runLabel: "iso-root", systemPrompt: TOOLS_PROMPT });\n'
            '  return { accepted: run.outcome.accepted, tools };\n'
            '}\n'
            '\n'
            '// Cross-hop leak probe: root calls inspect_hop_1 cleanly, then inspect_hop_2 tries to read hop_1!\n'
            'async function probeCrossHopLeak(record) {\n'
            '  const transport = createTeacherTextNeuralese();\n'
            '  const hop2Tools = [];\n'
            '  const turns = new Map();\n'
            '  const driver = async req => {\n'
            '    const name = callName(req.messages);\n'
            '    const t = turns.get(name) ?? 0;\n'
            '    turns.set(name, t + 1);\n'
            '    if (name === "solve_hop_chain") {\n'
            '      if (t === 0) return { calls: [["eval", { code: "const s1 = await inspect_hop_1(hop_questions[0]); return await inspect_hop_2(hop_questions[1], s1);", finish: true }]] };\n'
            '      return { calls: [["return_result", { status: "failed", reason: "done" }]] };\n'
            '    }\n'
            '    if (name === "inspect_hop_1") {\n'
            '      return { calls: [["eval", { code: "await hop_1.read_bucket(); return \'Stage 1 bridge digest: UNIQUE_HOP1_FACT\';", finish: true }]] };\n'
            '    }\n'
            '    if (name === "inspect_hop_2") {\n'
            '      for (const m of req.messages) if (m.role === "tool") hop2Tools.push(String(m.content));\n'
            '      if (t === 0) return { calls: [["eval", { code: "await hop_1.read_bucket(); return \'Stage 2 digest\';", finish: true }]] };\n'
            '      return { calls: [["return_result", { status: "failed", reason: "hop1 blocked in hop2" }]] };\n'
            '    }\n'
            '    return { calls: [["return_result", { status: "failed", reason: "unexpected" }]] };\n'
            '  };\n'
            '  const run = await executeProgram(record, transport.wrap(driver), { contextTokens: 16384, maxTurns: 12, rootSeed: 0, runId: "iso-hop2", runLabel: "iso-hop2", systemPrompt: TOOLS_PROMPT, neuralese: transport.runtime });\n'
            '  return { accepted: run.outcome.accepted, hop2Tools };\n'
            '}\n'
            '\n'
            '// Verify Neuralese<string> digest text actually reaches the blind consumer prompt.\n'
            'async function probeDigestDelivery(record) {\n'
            '  const transport = createTeacherTextNeuralese();\n'
            '  let consumerPrompt = "";\n'
            '  const driver = async req => {\n'
            '    const name = callName(req.messages);\n'
            '    const flat = (req.messages ?? []).map(m => typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map(p => p.text ?? "").join("") : "").join("\\n");\n'
            '    if (name === "answer_multidoc_fanin") {\n'
            '      const code = record.semantics.inputs.options\n'
            '        ? "const ev = await Promise.all(chunk_ids.map(id => inspect_chunk(id, question, options))); return (await decide(synthesize_choice, question, options, ev)).value;"\n'
            '        : "const ev = await Promise.all(chunk_ids.map(id => inspect_chunk(id, question))); return await synthesize_answer(question, ev);";\n'
            '      return { calls: [["eval", { code, finish: true }]] };\n'
            '    }\n'
            '    if (name === "inspect_chunk") {\n'
            '      return { calls: [["return_result", { status: "success", value: "UNIQUE_CHUNK_DIGEST_MARKER_9471" }]] };\n'
            '    }\n'
            '    if (name === "synthesize_answer" || name === "synthesize_choice") {\n'
            '      consumerPrompt = flat;\n'
            '      if (Array.isArray(req.tools) && req.tools.length === 0) return { text: JSON.stringify(record.semantics.expected), calls: [] };\n'
            '      return { calls: [["return_result", { status: "success", value: record.semantics.expected }]] };\n'
            '    }\n'
            '    return { calls: [["return_result", { status: "failed", reason: "unexpected " + name }]] };\n'
            '  };\n'
            '  const wrapped = transport.wrap(driver);\n'
            '  wrapped.decide = async req => {\n'
            '    const pieces = [];\n'
            '    for (const m of req.messages ?? []) {\n'
            '      if (typeof m?.content === "string") pieces.push(m.content);\n'
            '      else if (Array.isArray(m?.content)) {\n'
            '        for (const p of m.content) {\n'
            '          if (typeof p?.text === "string") pieces.push(p.text);\n'
            '          else if (p?.type === "teacher_text" && typeof p?.id === "string") {\n'
            '            const blk = transport.runtime.teacherText.get(p.id);\n'
            '            if (blk) pieces.push(blk.body);\n'
            '          }\n'
            '        }\n'
            '      }\n'
            '    }\n'
            '    consumerPrompt = pieces.join("\\n");\n'
            '    const target = JSON.stringify(record.semantics.expected);\n'
            '    return { log_probs: (req.options ?? []).map(o => (typeof o === "string" ? o : JSON.stringify(o)) === target || String(o) === String(record.semantics.expected) ? 0 : -20) };\n'
            '  };\n'
            '  const run = await executeProgram(record, wrapped, { contextTokens: 16384, maxTurns: 12, rootSeed: 0, runId: "digest-check", runLabel: "digest-check", systemPrompt: TOOLS_PROMPT, neuralese: transport.runtime });\n'
            '  return { accepted: run.outcome.accepted, digestDelivered: consumerPrompt.includes("UNIQUE_CHUNK_DIGEST_MARKER_9471") };\n'
            '}\n'
            '\n'
            'const faninParent = await probeRootLeak(faninRecord, "return await doc_chunk.read(chunk_ids[0]);");\n'
            'const seqParent = await probeRootLeak(seqRecord, "return JSON.stringify(await hop_1.read_bucket());");\n'
            'const crossHop = await probeCrossHopLeak(seqRecord);\n'
            'const digestCheck = await probeDigestDelivery(faninRecord);\n'
            'console.log(JSON.stringify({ faninParent, seqParent, crossHop, digestCheck }));\n'
        ),
        encoding='utf-8',
    )
    iso_proc = subprocess.run(
        [node, str(isolation_script), str(runtime), str(fanin_file), str(seq_file)],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ},
    )
    iso = json.loads(iso_proc.stdout.strip().splitlines()[-1])

    assert iso['faninParent']['accepted'] is not True
    fanin_msg = '\n'.join(iso['faninParent']['tools'])
    assert 'doc_chunk' in fanin_msg and 'callable-scope' in fanin_msg and 'unavailable in this call' in fanin_msg

    assert iso['seqParent']['accepted'] is not True
    seq_msg = '\n'.join(iso['seqParent']['tools'])
    assert 'hop_1' in seq_msg and 'callable-scope' in seq_msg and 'unavailable in this call' in seq_msg

    assert iso['crossHop']['accepted'] is not True
    hop2_msg = '\n'.join(iso['crossHop']['hop2Tools'])
    assert 'hop_1' in hop2_msg and 'callable-scope' in hop2_msg and 'unavailable in this call' in hop2_msg

    assert iso['digestCheck']['accepted'] is True
    assert iso['digestCheck']['digestDelivered'] is True
