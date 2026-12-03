"""CPU unit, structure-smoke, runtime parent-blindness, and real-data tests for
`scripts/rl_tasks/sources/bgkit_privileged_neuralese.py`."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.sources import bgkit_privileged_neuralese as bpn  # noqa: E402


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


def _synthetic_pubmed_item(pubid: str = '99000001', answer: str = 'yes') -> dict[str, Any]:
    raw_sections = [
        {'label': 'Background', 'text': 'Mitochondrial dynamics during programmed cell death remain debated.'},
        {'label': 'Methods', 'text': 'Live-cell confocal microscopy tracked leaf cells across four stages.'},
        {'label': 'Results', 'text': 'Mitochondria underwent rapid fragmentation and perinuclear clustering prior to collapse.'},
        {'label': 'Conclusions', 'text': 'Mitochondria play an active regulatory role in remodelling lace plant leaves.'},
    ]
    return {
        'pubid': pubid,
        'group': f'pubmedqa:{pubid}',
        'split': 'confirm',
        'question': 'Do mitochondria play a role in remodelling lace plant leaves during programmed cell death?',
        'answer': answer,
        'sections': bpn.coalesce_pubmed_sections(raw_sections),
        'raw_section_count': len(raw_sections),
        'long_answer': 'Results show mitochondrial dynamics play a role in remodelling.',
    }


def _synthetic_repo_item(repo: str = 'acme/synth-lib', row_idx: int = 0) -> dict[str, Any]:
    contents = {
        'pkg/camera/camera.py': (
            'import moderngl\n\n'
            'class Camera:\n'
            '    def init_context(self, ctx=None):\n'
            '        return ctx or moderngl.create_standalone_context()\n'
        ),
        'pkg/camera/frame.py': (
            'class CameraFrame:\n'
            '    def reset_euler(self):\n'
            '        self.euler = (0.0, 0.0, 0.0)\n'
        ),
        'pkg/scene/scene.py': (
            'from pkg.camera.camera import Camera\n\n'
            'class Scene:\n'
            '    def setup(self):\n'
            '        # calls init_context on the camera instance\n'
            '        self.camera = Camera()\n'
            '        self.camera.init_context()\n'
        ),
        'pkg/utils/config.py': (
            'DEFAULT_FPS = 60\n\n'
            'def load_config(path: str):\n'
            '    return {"fps": DEFAULT_FPS, "path": path}\n'
        ),
        'pkg/render/shader.py': (
            'def compile_shader(src: str) -> str:\n'
            '    return src.strip()\n'
        ),
        'tests/test_camera.py': (
            'def test_camera_smoke():\n'
            '    assert True\n'
        ),
    }
    return {
        'id': f'{repo}:{row_idx}',
        'repo': repo,
        'group': f'bgkit-repo:{repo}',
        'split': 'confirm',
        'upstream_split': 'eval',
        'question': 'Which file defines the function `init_context`?',
        'answer_path': 'pkg/camera/camera.py',
        'question_kind': 'def_func',
        'paths': list(contents.keys()),
        'contents_by_path': contents,
    }


# ------------------------------------------------------------------ 1. Partitioning & windowing

def test_coalesce_pubmed_sections_bounds_and_verbatim_preservation():
    raw = [{'label': f'Sec{i}', 'text': f'Unique clinical sentence number {i} with p < 0.0{i + 1}.'} for i in range(7)]
    merged = bpn.coalesce_pubmed_sections(raw, max_sections=4)
    assert len(merged) == 4
    assert [m['section_id'] for m in merged] == ['sec-1', 'sec-2', 'sec-3', 'sec-4']
    combined = '\n'.join(m['text'] for m in merged)
    for entry in raw:
        assert entry['text'] in combined

    # 3-section abstract stays unmerged.
    three = raw[:3]
    kept = bpn.coalesce_pubmed_sections(three, max_sections=4)
    assert len(kept) == 3
    assert [k['text'] for k in kept] == [t['text'] for t in three]


def test_window_file_content_preserves_queried_symbol_in_large_file():
    filler = '\n'.join(f'def helper_{i}(): return {i}' for i in range(400))
    needle = '\ndef target_symbol_xyz(x: int) -> int:\n    return x * 42\n'
    big = filler + needle + filler
    assert len(big) > 10000
    windowed = bpn.window_file_content(big, 'Which file defines the function `target_symbol_xyz`?', max_chars=2000)
    assert len(windowed) <= 2200
    assert 'def target_symbol_xyz' in windowed
    assert 'return x * 42' in windowed


def test_partition_repo_subtrees_disjoint_balanced_and_gold_intact():
    item = _synthetic_repo_item()
    subtrees, gold_slot = bpn.partition_repo_subtrees(
        item['repo'],
        item['paths'],
        item['contents_by_path'],
        item['answer_path'],
        item['question'],
        seed=20261203,
    )
    assert [st['subtree_id'] for st in subtrees] == list(bpn.SUBTREE_SLOTS)
    assert gold_slot in bpn.SUBTREE_SLOTS

    seen_paths: list[str] = []
    gold_holders: list[str] = []
    for st in subtrees:
        assert st['files']
        for f in st['files']:
            seen_paths.append(f['path'])
            if f['path'] == item['answer_path']:
                gold_holders.append(st['subtree_id'])
                assert 'def init_context' in f['content']
    assert len(seen_paths) == len(set(seen_paths))
    assert gold_holders == [gold_slot]

    # Across many seeds/questions, gold_slot distributes across all 4 slots (no slot bias).
    slots_seen = set()
    for i in range(40):
        _, slot = bpn.partition_repo_subtrees(
            item['repo'],
            item['paths'],
            item['contents_by_path'],
            item['answer_path'],
            f'Which file defines the function `init_context`? ({i})',
            seed=i,
        )
        slots_seen.add(slot)
    assert slots_seen == set(bpn.SUBTREE_SLOTS)


# ------------------------------------------------------------------ 2. Program structure & modes

def test_pubmed_strict_handle_vs_structured_program_structure():
    strict_case = bpn.make_pubmed_case(_synthetic_pubmed_item(), bottleneck_mode='strict_handle')
    struct_case = bpn.make_pubmed_case(_synthetic_pubmed_item(), bottleneck_mode='structured')

    expected_files = {
        'adjudicate_study.nl',
        'adjudicate_study/inspect_section.nl',
        'adjudicate_study/render_verdict.nl',
    }
    assert set(strict_case['semantics']['files'].keys()) == expected_files
    assert set(struct_case['semantics']['files'].keys()) == expected_files

    # Strict handle: zero prose/stance/summary fields in visible Neuralese payload.
    strict_inspect = strict_case['semantics']['files']['adjudicate_study/inspect_section.nl']
    assert bpn.STRICT_SECTION_NOTE_T in strict_inspect
    assert 'returns: "Neuralese<SectionNote>"' in strict_inspect
    assert 'supports_yes' not in strict_inspect
    assert 'stance' not in strict_inspect
    assert 'summary' not in strict_inspect

    # Structured opt-in carries explicit stance + summary fields.
    struct_inspect = struct_case['semantics']['files']['adjudicate_study/inspect_section.nl']
    assert json.dumps(bpn.STRUCTURED_SECTION_NOTE_T) in struct_inspect
    assert 'supports_yes' in struct_inspect
    assert 'summary' in struct_inspect

    # Parent blindness & readout: decision wiring.
    assert strict_case['semantics']['service_scopes'] == {'study': ['adjudicate_study/inspect_section.nl']}
    assert 'Mitochondrial dynamics' not in json.dumps(strict_case['semantics']['inputs'])
    assert 'Promise.all' in strict_case['semantics']['files']['adjudicate_study.nl']
    render_src = strict_case['semantics']['files']['adjudicate_study/render_verdict.nl']
    assert 'readout: decision' in render_src
    assert 'notes: "Neuralese<SectionNote>[]"' in render_src


def test_repo_neuralese_tree_vs_flat_agentic_and_strict_vs_structured():
    item = _synthetic_repo_item()
    tree_strict = bpn.make_repo_case(item, workflow_mode='neuralese_tree', bottleneck_mode='strict_handle')
    tree_struct = bpn.make_repo_case(item, workflow_mode='neuralese_tree', bottleneck_mode='structured')
    flat = bpn.make_repo_case(item, workflow_mode='flat_agentic')

    # Neuralese tree: 3-file parent-blind program.
    assert set(tree_strict['semantics']['files'].keys()) == {
        'locate_in_repo.nl',
        'locate_in_repo/inspect_subtree.nl',
        'locate_in_repo/select_subtree.nl',
    }
    assert tree_strict['semantics']['service_scopes'] == {'repo': ['locate_in_repo/inspect_subtree.nl']}
    assert 'init_context' in tree_strict['semantics']['inputs']['question']
    # No raw code and no file paths leaked in root inputs!
    inputs_json = json.dumps(tree_strict['semantics']['inputs'])
    assert 'moderngl' not in inputs_json
    assert 'camera.py' not in inputs_json
    assert tree_strict['semantics']['expected'] in bpn.SUBTREE_SLOTS

    # Strict handle omits matched_files & summary; structured includes them.
    strict_inspect = tree_strict['semantics']['files']['locate_in_repo/inspect_subtree.nl']
    assert bpn.STRICT_SUBTREE_NOTE_T in strict_inspect
    assert 'matched_files' not in strict_inspect
    assert 'summary' not in strict_inspect
    struct_inspect = tree_struct['semantics']['files']['locate_in_repo/inspect_subtree.nl']
    assert bpn.STRUCTURED_SUBTREE_NOTE_T in struct_inspect
    assert 'matched_files' in struct_inspect

    select_src = tree_strict['semantics']['files']['locate_in_repo/select_subtree.nl']
    assert 'readout: decision' in select_src
    assert 'notes: "Neuralese<SubtreeNote>[]"' in select_src
    assert 'Promise.all' in tree_strict['semantics']['files']['locate_in_repo.nl']

    # Flat agentic: single root file, direct repo service access, zero forced nesting, exact path oracle!
    assert set(flat['semantics']['files'].keys()) == {'locate_in_repo.nl'}
    assert 'service_scopes' not in flat['semantics']
    assert 'repo' in flat['semantics']['services']
    assert flat['semantics']['expected'] == 'pkg/camera/camera.py'
    assert flat['family'] == f'ext_{bpn.SOURCE}_{bpn.REPO_FLAT_FAMILY}'
    # Same repo-level custody group across both modes!
    assert flat['source_groups'] == tree_strict['source_groups'] == ['bgkit-repo:acme/synth-lib']
    assert flat['curriculum']['split_group'] == tree_strict['curriculum']['split_group']


# ------------------------------------------------------------------ 3. Held-out exclusion & leakage guards

def test_verify_zero_held_overlap_fails_closed(tmp_path: Path):
    held_manifest = tmp_path / 'fake_held.json'
    held_manifest.write_text(
        json.dumps({
            'schema': 'natlang.rl-held-reservations/1',
            'groups': ['pubmedqa:99000001', 'bgkit-repo:acme/synth-lib'],
        }),
        encoding='utf-8',
    )
    pub_case = bpn.make_pubmed_case(_synthetic_pubmed_item('99000001'))
    repo_case = bpn.make_repo_case(_synthetic_repo_item('acme/synth-lib'))
    with pytest.raises(ValueError, match='overlap held_eval.training_exclusion_ids'):
        bpn.verify_zero_held_overlap([pub_case], held_manifest=held_manifest)
    with pytest.raises(ValueError, match='overlap held_eval.training_exclusion_ids'):
        bpn.verify_zero_held_overlap([repo_case], held_manifest=held_manifest)


def test_load_repo_tree_enforces_eval_repos_heldout_barrier(tmp_path: Path):
    import pyarrow as pa
    import pyarrow.parquet as pq
    from tokenizers import Tokenizer
    from tokenizers.models import WordLevel
    from tokenizers.pre_tokenizers import Whitespace

    # Build minimal local tokenizer.json (no HF cache required).
    vocab = {'<unk>': 0, 'def': 1, 'foo': 2, 'pass': 3}
    tok = Tokenizer(WordLevel(vocab=vocab, unk_token='<unk>'))
    tok.pre_tokenizer = Whitespace()
    tok_path = tmp_path / 'tok.json'
    tok.save(str(tok_path))

    (tmp_path / 'eval_repos_heldout.txt').write_text('org/held-repo\n', encoding='utf-8')
    # Deliberately leak org/held-repo into repo_tree_v6.parquet -> must raise AssertionError!
    pq.write_table(
        pa.table({
            'repo': ['org/held-repo'],
            'question': ['Which file defines `foo`?'],
            'answer': ['a.py'],
            'n_files': [4],
            'split': ['train'],
        }),
        tmp_path / 'repo_tree_v6.parquet',
    )
    empty_repos = pa.table({
        'repo': pa.array([], type=pa.string()),
        'paths': pa.array([], type=pa.list_(pa.string())),
        'file_ids': pa.array([], type=pa.list_(pa.list_(pa.int32()))),
    })
    pq.write_table(empty_repos, tmp_path / 'repo_tree_v6.parquet.repos.parquet')
    pq.write_table(
        pa.table({
            'repo': pa.array([], type=pa.string()),
            'question': pa.array([], type=pa.string()),
            'answer': pa.array([], type=pa.string()),
            'n_files': pa.array([], type=pa.int64()),
            'split': pa.array([], type=pa.string()),
        }),
        tmp_path / 'repo_tree_v6_heldout.parquet',
    )
    pq.write_table(empty_repos, tmp_path / 'repo_tree_v6_heldout.parquet.repos.parquet')

    with pytest.raises(AssertionError, match='heldout repo'):
        bpn.load_repo_tree(tmp_path, tokenizer_path=tok_path)


# ------------------------------------------------------------------ 4. Live ts-host verify, smoke & runtime blindness

def _run_blindness_probe(node: str, runtime: Path, case_path: Path, eval_code: str, tmp_path: Path) -> dict[str, Any]:
    probe_script = tmp_path / 'probe_blindness.mjs'
    probe_script.write_text(
        (
            'import fs from "node:fs";\n'
            'const [runtime, samplePath, code] = process.argv.slice(2);\n'
            'const { executeProgram } = await import(runtime + "/dist/teacher/collector.js");\n'
            'const { TOOLS_PROMPT } = await import(runtime + "/dist/native/prompt.js");\n'
            'const record = JSON.parse(fs.readFileSync(samplePath, "utf8").split("\\n").filter(Boolean)[0]);\n'
            'let step = 0;\n'
            'const toolOutputs = [];\n'
            'const driver = async (req) => {\n'
            '  for (const m of req.messages) if (m.role === "tool") toolOutputs.push(String(m.content));\n'
            '  if (step++ === 0) return { calls: [["eval", { code, finish: true }]] };\n'
            '  return { calls: [["return_result", { status: "failed", reason: "service unavailable as expected" }]] };\n'
            '};\n'
            'const run = await executeProgram(record, driver, {\n'
            '  contextTokens: 16384, maxTurns: 4, rootSeed: 0, sourceReferenceOnly: true,\n'
            '  runId: "blindness-probe", runLabel: "blindness-probe", systemPrompt: TOOLS_PROMPT,\n'
            '});\n'
            'console.log(JSON.stringify({ status: run.outcome.status, accepted: run.outcome.accepted, value: run.outcome.value, toolOutputs }));\n'
        ),
        encoding='utf-8',
    )
    proc = subprocess.run(
        [node, str(probe_script), str(runtime), str(case_path), eval_code],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ},
    )
    return json.loads(proc.stdout.strip().splitlines()[-1])


@pytest.mark.parametrize('bottleneck_mode', ['strict_handle', 'structured'])
def test_live_ts_host_verify_smoke_and_blindness_synthetic(tmp_path: Path, bottleneck_mode: str):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    pub_cases = [
        bpn.make_pubmed_case(_synthetic_pubmed_item('99000001', 'yes'), bottleneck_mode=bottleneck_mode),
        bpn.make_pubmed_case(_synthetic_pubmed_item('99000002', 'no'), bottleneck_mode=bottleneck_mode),
    ]
    repo_tree_cases = [
        bpn.make_repo_case(_synthetic_repo_item('acme/synth-a', 0), workflow_mode='neuralese_tree', bottleneck_mode=bottleneck_mode),
        bpn.make_repo_case(_synthetic_repo_item('acme/synth-b', 1), workflow_mode='neuralese_tree', bottleneck_mode=bottleneck_mode),
    ]
    repo_flat_cases = [
        bpn.make_repo_case(_synthetic_repo_item('acme/synth-c', 2), workflow_mode='flat_agentic'),
    ]

    all_cases = pub_cases + repo_tree_cases + repo_flat_cases
    jsonl_path = tmp_path / f'cases_{bottleneck_mode}.jsonl'
    bpn.jsonl_write(jsonl_path, all_cases)

    # 1. Official verify.mjs (reference + wrong controls + aliases).
    verify_dir = tmp_path / f'verify_{bottleneck_mode}'
    proc = subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(jsonl_path), str(verify_dir), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    report = json.loads((verify_dir / 'verification.json').read_text(encoding='utf-8'))
    summary = report['summary']
    assert summary['cases'] == len(all_cases), proc.stdout + proc.stderr
    assert summary['kept'] == len(all_cases), report['failures']
    assert summary['reference_ok'] == len(all_cases)
    assert summary['wrong_controls'] >= 10
    assert summary['wrong_accepted'] == 0
    assert summary['wrong_errors'] == 0

    # 2. Official structure_smoke.mjs proving neuralese_refs_in_graph > 0 and real decision calls.
    smoke_path = tmp_path / f'smoke_{bottleneck_mode}.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(jsonl_path), str(smoke_path), '2'],
        capture_output=True,
        text=True,
        check=True,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] == len(all_cases)
    assert smoke['summary']['accepted'] == len(all_cases), smoke['summary']['failed']
    assert smoke['summary']['failed'] == []

    by_id = {r['id']: r for r in smoke['results']}
    for c in pub_cases:
        res = by_id[c['id']]
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls']['inspect_section'] == 4
        assert res['child_calls']['render_verdict'] == 1
        assert res['neuralese_refs_in_graph'] > 0
    for c in repo_tree_cases:
        res = by_id[c['id']]
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls']['inspect_subtree'] == 4
        assert res['child_calls']['select_subtree'] == 1
        assert res['neuralese_refs_in_graph'] > 0
    for c in repo_flat_cases:
        res = by_id[c['id']]
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls'] == {}
        assert res['value'] == 'pkg/camera/camera.py'

    # 3. Runtime parent blindness enforcement for PubMedQA: root calling `study.read_section` fails with callable-scope.
    pub_only = tmp_path / f'pub_blind_{bottleneck_mode}.jsonl'
    bpn.jsonl_write(pub_only, [pub_cases[0]])
    pub_probe = _run_blindness_probe(
        node, runtime, pub_only,
        'return await study.read_section({ section_id: section_ids[0] });',
        tmp_path,
    )
    assert pub_probe['accepted'] is not True
    pub_out = '\n'.join(pub_probe['toolOutputs'])
    assert 'study' in pub_out
    assert 'callable-scope' in pub_out
    assert 'unavailable in this call' in pub_out

    # 4. Runtime parent blindness enforcement for Repo Tree (neuralese_tree): root calling `repo.read_subtree` fails!
    repo_only = tmp_path / f'repo_blind_{bottleneck_mode}.jsonl'
    bpn.jsonl_write(repo_only, [repo_tree_cases[0]])
    repo_probe = _run_blindness_probe(
        node, runtime, repo_only,
        'return await repo.read_subtree({ subtree_id: subtree_ids[0] });',
        tmp_path,
    )
    assert repo_probe['accepted'] is not True
    repo_out = '\n'.join(repo_probe['toolOutputs'])
    assert 'repo' in repo_out
    assert 'callable-scope' in repo_out
    assert 'unavailable in this call' in repo_out

    # 5. Contrast: Repo flat_agentic IS allowed to call `repo.read_file` directly from root!
    flat_only = tmp_path / f'flat_direct_{bottleneck_mode}.jsonl'
    bpn.jsonl_write(flat_only, [repo_flat_cases[0]])
    flat_probe = _run_blindness_probe(
        node, runtime, flat_only,
        'const text = await repo.read_file({ path: "pkg/camera/camera.py" }); return text.includes("init_context") ? "pkg/camera/camera.py" : "wrong";',
        tmp_path,
    )
    assert flat_probe['accepted'] is True
    assert flat_probe['value'] == 'pkg/camera/camera.py'


# ------------------------------------------------------------------ 5. Real NVMe / HDD dataset integration test

def _require_real_datasets() -> tuple[Path, Path, Path]:
    bgkit_dir = bpn.default_bgkit_tasks_dir()
    pubmed_path = bpn.default_pubmed_path()
    tok_path = bpn.default_lfm25_tokenizer_path()
    if not pubmed_path.exists():
        pytest.skip(f'PubMedQA parquet not present at {pubmed_path}')
    if not (bgkit_dir / 'repo_tree_v6.parquet').exists() or not (bgkit_dir / 'eval_repos_heldout.txt').exists():
        pytest.skip(f'bgkit repo_tree_v6 files not present at {bgkit_dir}')
    if tok_path is None or not tok_path.exists():
        pytest.skip('LFM2.5 tokenizer.json not available (e.g. empty HF_HUB_CACHE)')
    return bgkit_dir, pubmed_path, tok_path


def test_real_bgkit_build_split_disjointness_held_exclusion_and_ts_host(tmp_path: Path):
    bgkit_dir, pubmed_path, tok_path = _require_real_datasets()

    # Verify CLI build-split in default strict_handle + neuralese_tree mode.
    out_tree = tmp_path / 'split_neuralese_tree'
    rc = bpn.main([
        'build-split',
        '--out', str(out_tree),
        '--train-size', '6',
        '--dev-size', '4',
        '--confirm-size', '4',
        '--bgkit-tasks-dir', str(bgkit_dir),
        '--pubmed-path', str(pubmed_path),
        '--tokenizer-path', str(tok_path),
    ])
    assert rc == 0

    manifest = json.loads((out_tree / 'split.json').read_text(encoding='utf-8'))
    assert manifest['bottleneck_mode'] == 'strict_handle'
    assert manifest['repo_workflow_mode'] == 'neuralese_tree'
    assert manifest['counts'] == {'train': 12, 'dev': 8, 'confirm': 8}
    assert manifest['family_counts']['pubmed'] == {'train': 6, 'dev': 4, 'confirm': 4}
    assert manifest['family_counts']['repo_tree'] == {'train': 6, 'dev': 4, 'confirm': 4}
    assert manifest['leakage_receipt']['cross_split_group_overlap'] == 0
    assert manifest['leakage_receipt']['heldout_repos_in_train_or_dev'] == 0
    assert manifest['held_exclusion']['verified'] is True
    assert manifest['held_exclusion']['overlap_count'] == 0
    # Confirm real PubMedQA loader excluded any held_eval pubids cleanly.
    assert manifest['provenance']['pubmed']['kept_studies'] >= 990

    # Verify cross-split split_group disjointness and heldout repo separation on emitted JSONLs.
    heldout_repos = bpn.load_heldout_repo_names(bgkit_dir)
    groups_by_split: dict[str, set[str]] = {}
    for sp in ('train', 'dev', 'confirm'):
        rows = [json.loads(line) for line in (out_tree / sp / 'cases.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
        groups_by_split[sp] = {r['curriculum']['split_group'] for r in rows}
        for r in rows:
            assert r['source_groups'] == [r['curriculum']['split_group']]
            meta = r['curriculum']['external']['bgkit_privileged']
            if meta['family'] == 'repo_tree':
                if sp in ('train', 'dev'):
                    assert meta['repo'] not in heldout_repos
                else:
                    assert meta['repo'] in heldout_repos
    assert not (groups_by_split['train'] & groups_by_split['dev'])
    assert not (groups_by_split['train'] & groups_by_split['confirm'])
    assert not (groups_by_split['dev'] & groups_by_split['confirm'])

    # Also build flat_agentic repo_tree split on the exact same confirm repos and verify parity.
    out_flat = tmp_path / 'split_repo_flat'
    flat_manifest = bpn.build_split(
        out_flat,
        families=('repo_tree',),
        repo_workflow_mode='flat_agentic',
        train_size=4,
        dev_size=4,
        confirm_size=4,
        bgkit_tasks_dir=bgkit_dir,
        tokenizer_path=tok_path,
    )
    assert flat_manifest['repo_workflow_mode'] == 'flat_agentic'
    assert flat_manifest['held_exclusion']['verified'] is True
    assert flat_manifest['counts'] == {'train': 4, 'dev': 4, 'confirm': 4}

    # Run live ts-host verify.mjs + structure_smoke.mjs on real confirm splits!
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if node and runtime:
        for label, sample_path, expected_count in (
            ('tree', out_tree / 'confirm' / 'cases.jsonl', 8),
            ('flat', out_flat / 'confirm' / 'cases.jsonl', 4),
        ):
            vdir = tmp_path / f'real_verify_{label}'
            subprocess.run(
                [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(sample_path), str(vdir), '4'],
                capture_output=True,
                text=True,
                check=True,
            )
            vrep = json.loads((vdir / 'verification.json').read_text(encoding='utf-8'))
            assert vrep['summary']['cases'] == expected_count
            assert vrep['summary']['kept'] == expected_count, vrep['failures']
            assert vrep['summary']['wrong_accepted'] == 0

            spath = tmp_path / f'real_smoke_{label}.json'
            subprocess.run(
                [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(sample_path), str(spath), '2'],
                capture_output=True,
                text=True,
                check=True,
            )
            srep = json.loads(spath.read_text(encoding='utf-8'))
            assert srep['summary']['runs'] >= 2
            assert srep['summary']['accepted'] == srep['summary']['runs'], srep['summary']['failed']
            if label == 'tree':
                for res in srep['results']:
                    assert res['neuralese_refs_in_graph'] > 0
