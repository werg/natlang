"""CPU unit, structure-smoke, runtime parent-blindness, and real-data tests for
`scripts/rl_tasks/sources/bgkit_privileged_neuralese.py` (all 4 families)."""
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
        'group': f'git:{repo}',
        'split': 'confirm',
        'upstream_split': 'eval',
        'question': 'Which file defines the function `init_context`?',
        'answer_path': 'pkg/camera/camera.py',
        'question_kind': 'def_func',
        'paths': list(contents.keys()),
        'contents_by_path': contents,
    }


def _synthetic_memory_item(episode: int = 880001, *, qtype: str = 'single_session', target: str = 'Ballet classes') -> dict[str, Any]:
    sessions = [
        '[session on 2022/03/01 (Tue) 10:00]\nuser: Good morning!\nassistant: Good morning! How is your week going?',
        '[session on 2022/04/15 (Fri) 14:30]\nuser: I signed up for cooking lessons last weekend.\nassistant: That sounds fun!',
        '[session on 2022/06/20 (Mon) 18:00]\nuser: As a child my parents forced me to take Ballet classes every Saturday.\nassistant: Did you ever grow to enjoy them?',
        '[session on 2022/08/10 (Wed) 09:15]\nuser: I am planning a trip to Lisbon next spring.\nassistant: Lisbon is wonderful in spring!',
        '[session on 2022/10/05 (Wed) 20:00]\nuser: I adopted a golden retriever named Mochi.\nassistant: Congrats on adopting Mochi!',
        '[session on 2022/11/12 (Sat) 11:00]\nuser: I brewed some espresso this morning.\nassistant: Nice way to start Saturday.',
        '[session on 2022/12/19 (Mon) 16:45]\nuser: Looking forward to the holiday break.\nassistant: Hope you get lots of rest.',
        '[session on 2023/01/08 (Sun) 13:20]\nuser: Just finished reading a mystery novel.\nassistant: Which author did you read?',
    ]
    is_abst = qtype == 'abstention'
    return {
        'id': f'chronicles-{episode}:0',
        'episode': episode,
        'group': f'memory-episode:chronicles:{episode}',
        'split': 'confirm',
        'upstream_split': 'eval',
        'qtype': qtype,
        'asked_on': '(asked on 2023/02/01 (Wed) 09:00)',
        'question': (
            'What brand of bicycle do I own?'
            if is_abst
            else 'What type of dance classes did I say I was forced to take as a child?'
        ),
        'target': bpn.MEMORY_ABSTENTION_ANSWER if is_abst else target,
        'raw_target': 'That was not mentioned in our conversations.' if is_abst else target,
        'sessions': sessions,
        'n_sessions': len(sessions),
        'distractor_pool': ['Salsa lessons', 'Espresso', 'Lisbon', 'Mochi'],
    }


def _create_bare_git_repo_fixture(tmp_path: Path, repo_rel: str) -> tuple[Path, str, str]:
    """Create a real bare git repo with a buggy `parent_commit` and fixed `fix_commit`."""
    work = tmp_path / 'work_repo'
    bare = tmp_path / 'repos' / repo_rel
    work.mkdir(parents=True)
    bare.parent.mkdir(parents=True, exist_ok=True)
    env = {
        **bpn.GIT_ENV,
        'GIT_AUTHOR_NAME': 'Test',
        'GIT_AUTHOR_EMAIL': 'test@example.com',
        'GIT_COMMITTER_NAME': 'Test',
        'GIT_COMMITTER_EMAIL': 'test@example.com',
    }
    subprocess.run(['git', 'init', '-q', str(work)], env=env, check=True)
    files_v1 = {
        'src/validate/format.py': 'def check_file_format(headers):\n    if "sections" not in headers:\n        raise ValueError("missing sections")\n',
        'src/validate/links.py': 'def check_links(urls):\n    return [u for u in urls if u.startswith("https://")]\n',
        'src/parser/markdown.py': 'def parse_table(text):\n    return text.splitlines()\n',
        'src/cli/runner.py': 'def run_cli(argv):\n    return len(argv)\n',
        'src/utils/io.py': 'def read_utf8(path):\n    return open(path).read()\n',
    }
    for rel, body in files_v1.items():
        fp = work / rel
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text(body, encoding='utf-8')
    subprocess.run(['git', '-C', str(work), 'add', '.'], env=env, check=True)
    subprocess.run(['git', '-C', str(work), 'commit', '-q', '-m', 'initial commit'], env=env, check=True)
    parent_sha = subprocess.run(
        ['git', '-C', str(work), 'rev-parse', 'HEAD'], env=env, capture_output=True, text=True, check=True,
    ).stdout.strip()

    # Second commit fixes the bug — must NOT be visible in parent_commit snapshot!
    (work / 'src/validate/format.py').write_text(
        'def check_file_format(headers):\n    if "columns" not in headers:\n        raise ValueError("missing columns")\n',
        encoding='utf-8',
    )
    subprocess.run(['git', '-C', str(work), 'add', '.'], env=env, check=True)
    subprocess.run(['git', '-C', str(work), 'commit', '-q', '-m', 'Change sections -> columns in error message'], env=env, check=True)
    fix_sha = subprocess.run(
        ['git', '-C', str(work), 'rev-parse', 'HEAD'], env=env, capture_output=True, text=True, check=True,
    ).stdout.strip()

    subprocess.run(['git', 'clone', '--bare', '-q', str(work), str(bare)], env=env, check=True)
    return tmp_path / 'repos', parent_sha, fix_sha


# ------------------------------------------------------------------ 1. Partitioning, windowing & stem-leak filter

def test_coalesce_pubmed_sections_bounds_and_verbatim_preservation():
    raw = [{'label': f'Sec{i}', 'text': f'Unique clinical sentence number {i} with p < 0.0{i + 1}.'} for i in range(7)]
    merged = bpn.coalesce_pubmed_sections(raw, max_sections=4)
    assert len(merged) == 4
    assert [m['section_id'] for m in merged] == ['sec-1', 'sec-2', 'sec-3', 'sec-4']
    combined = '\n'.join(m['text'] for m in merged)
    for entry in raw:
        assert entry['text'] in combined

    three = raw[:3]
    kept = bpn.coalesce_pubmed_sections(three, max_sections=4)
    assert len(kept) == 3
    assert [k['text'] for k in kept] == [t['text'] for t in three]


def test_is_bug_loc_stem_leak_detects_non_generic_stems_only():
    assert bpn.is_bug_loc_stem_leak('This repository has a bug: fix langwatch tracing.', 'src/tracing/langwatch.py') is True
    assert bpn.is_bug_loc_stem_leak('Fix Camera frame crash', 'manimlib/camera/camera.py') is True
    # Generic stems and short stems (<4 chars) are NOT treated as leaks.
    assert bpn.is_bug_loc_stem_leak('Fix main entrypoint crash', 'pkg/main.py') is False
    assert bpn.is_bug_loc_stem_leak('Fix utils helper bug', 'pkg/utils.py') is False
    assert bpn.is_bug_loc_stem_leak('Fix test runner issue', 'pkg/test.py') is False
    assert bpn.is_bug_loc_stem_leak('Fix io error on empty stream', 'pkg/io.py') is False
    # Clean non-leaking bug message.
    assert bpn.is_bug_loc_stem_leak('Change sections -> columns in error message', 'src/validate/format.py') is False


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


# ------------------------------------------------------------------ 2. Program structure, custody keys & modes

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

    strict_inspect = strict_case['semantics']['files']['adjudicate_study/inspect_section.nl']
    assert bpn.STRICT_SECTION_NOTE_T in strict_inspect
    assert 'returns: "Neuralese<SectionNote>"' in strict_inspect
    assert 'supports_yes' not in strict_inspect
    assert 'stance' not in strict_inspect
    assert 'summary' not in strict_inspect

    struct_inspect = struct_case['semantics']['files']['adjudicate_study/inspect_section.nl']
    assert json.dumps(bpn.STRUCTURED_SECTION_NOTE_T) in struct_inspect
    assert 'supports_yes' in struct_inspect
    assert 'summary' in struct_inspect

    assert strict_case['semantics']['service_scopes'] == {'study': ['adjudicate_study/inspect_section.nl']}
    assert 'Mitochondrial dynamics' not in json.dumps(strict_case['semantics']['inputs'])
    assert 'Promise.all' in strict_case['semantics']['files']['adjudicate_study.nl']
    render_src = strict_case['semantics']['files']['adjudicate_study/render_verdict.nl']
    assert 'readout: decision' in render_src
    assert 'notes: "Neuralese<SectionNote>[]"' in render_src


def test_repo_neuralese_tree_vs_flat_agentic_and_git_custody_key():
    item = _synthetic_repo_item()
    tree_strict = bpn.make_repo_case(item, workflow_mode='neuralese_tree', bottleneck_mode='strict_handle')
    tree_struct = bpn.make_repo_case(item, workflow_mode='neuralese_tree', bottleneck_mode='structured')
    flat = bpn.make_repo_case(item, workflow_mode='flat_agentic')

    assert set(tree_strict['semantics']['files'].keys()) == {
        'locate_in_repo.nl',
        'locate_in_repo/inspect_subtree.nl',
        'locate_in_repo/select_subtree.nl',
    }
    assert tree_strict['semantics']['service_scopes'] == {'repo': ['locate_in_repo/inspect_subtree.nl']}
    inputs_json = json.dumps(tree_strict['semantics']['inputs'])
    assert 'moderngl' not in inputs_json
    assert 'camera.py' not in inputs_json
    assert tree_strict['semantics']['expected'] in bpn.SUBTREE_SLOTS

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

    assert set(flat['semantics']['files'].keys()) == {'locate_in_repo.nl'}
    assert 'service_scopes' not in flat['semantics']
    assert flat['semantics']['expected'] == 'pkg/camera/camera.py'
    assert flat['family'] == f'ext_{bpn.SOURCE}_{bpn.REPO_FLAT_FAMILY}'
    # Unified `git:{repo}` custody key matching `git_history.py`!
    assert flat['source_groups'] == tree_strict['source_groups'] == ['git:acme/synth-lib']
    assert flat['curriculum']['split_group'] == tree_strict['curriculum']['split_group'] == 'git:acme/synth-lib'


# ------------------------------------------------------------------ 3. Family C: repo_localisation bare git & filters

def test_repo_localisation_bare_git_snapshot_and_defect_filters(tmp_path: Path):
    repos_root, parent_sha, fix_sha = _create_bare_git_repo_fixture(tmp_path, 'acme/validator')
    tasks_dir = tmp_path / 'tasks'
    tasks_dir.mkdir()
    (tasks_dir / 'eval_repos_heldout.txt').write_text('held/secret-repo\n', encoding='utf-8')

    # Write 4 rows to v3: 1 clean, 1 multi-function (rejected), 1 file_stem_in_message (rejected), 1 stem-in-q (rejected).
    v3_rows = [
        {
            'task_id': 'loc:clean1',
            'repo': 'acme/validator',
            'fix_commit': fix_sha,
            'parent_commit': parent_sha,
            'message': 'Change sections -> columns in error message',
            'files': ['src/validate/format.py'],
            'functions': ['src/validate/format.py::check_file_format'],
            'file_stem_in_message': False,
            'question': 'This repository has a bug: Change sections -> columns in error message. Which file and function need to change?',
            'answer': 'src/validate/format.py::check_file_format',
        },
        {
            'task_id': 'loc:multifunc',
            'repo': 'acme/validator',
            'fix_commit': fix_sha,
            'parent_commit': parent_sha,
            'message': 'Fix two functions',
            'files': ['src/validate/format.py'],
            'functions': ['src/validate/format.py::a', 'src/validate/format.py::b'],
            'file_stem_in_message': False,
            'question': 'This repository has a bug: Fix two functions. Which file and function need to change?',
            'answer': 'src/validate/format.py::a',
        },
        {
            'task_id': 'loc:stemflag',
            'repo': 'acme/validator',
            'fix_commit': fix_sha,
            'parent_commit': parent_sha,
            'message': 'Fix format error',
            'files': ['src/validate/format.py'],
            'functions': ['src/validate/format.py::check_file_format'],
            'file_stem_in_message': True,
            'question': 'This repository has a bug: Fix format error. Which file and function need to change?',
            'answer': 'src/validate/format.py::check_file_format',
        },
        {
            'task_id': 'loc:stemtext',
            'repo': 'acme/validator',
            'fix_commit': fix_sha,
            'parent_commit': parent_sha,
            'message': 'Fix format checking bug',
            'files': ['src/validate/format.py'],
            'functions': ['src/validate/format.py::check_file_format'],
            'file_stem_in_message': False,
            'question': 'This repository has a bug: Fix format checking bug. Which file and function need to change?',
            'answer': 'src/validate/format.py::check_file_format',
        },
    ]
    (tasks_dir / 'repo_localisation_tasks_v3.jsonl').write_text(
        '\n'.join(json.dumps(r) for r in v3_rows) + '\n', encoding='utf-8',
    )
    (tasks_dir / 'repo_localisation_tasks_heldout.jsonl').write_text('', encoding='utf-8')

    items, meta = bpn.load_repo_localisation(tasks_dir, bgkit_repos_dir=repos_root)
    assert len(items) == 1
    assert items[0]['task_id'] == 'loc:clean1'
    assert items[0]['group'] == 'git:acme/validator'
    assert meta['filter_stats']['skipped_multi_target'] == 1
    assert meta['filter_stats']['skipped_stem_leak'] == 2

    # Snapshot MUST contain parent_commit ("missing sections"), NEVER fix_commit ("missing columns")!
    gold_src = items[0]['contents_by_path']['src/validate/format.py']
    assert 'missing sections' in gold_src
    assert 'missing columns' not in gold_src

    # Build both neuralese_tree and flat_agentic cases: verify zero git history in service!
    deep_case = bpn.make_repo_localisation_case(items[0], workflow_mode='neuralese_tree', bottleneck_mode='strict_handle')
    flat_case = bpn.make_repo_localisation_case(items[0], workflow_mode='flat_agentic')
    assert deep_case['source_groups'] == flat_case['source_groups'] == ['git:acme/validator']
    assert deep_case['semantics']['service_scopes'] == {'repo': ['locate_in_repo/inspect_subtree.nl']}
    assert 'service_scopes' not in flat_case['semantics']
    assert 'export function search(' in flat_case['semantics']['services']['repo']
    for forbidden_fn in ('export function log(', 'export function diff(', 'export function blame(', 'export function show('):
        assert forbidden_fn not in flat_case['semantics']['services']['repo']
    assert fix_sha not in flat_case['semantics']['services']['repo']
    assert deep_case['curriculum']['external']['bgkit_privileged']['git_history_exposed'] is False


# ------------------------------------------------------------------ 4. Family D: memory_verbatim filters & held-v3 guard

def test_memory_verbatim_filters_held_v3_and_v2_pairs_dedup(tmp_path: Path):
    import pyarrow as pa
    import pyarrow.parquet as pq

    base_sessions = _synthetic_memory_item()['sessions']
    rows = [
        # 1. Held-v3 episode 22544 -> MUST be excluded!
        {'context': json.dumps(base_sessions), 'prompt': json.dumps(['What dance classes?']), 'target': 'Ballet classes', 'split': 'train',
         'meta': json.dumps({'source': 'chronicles+teacher', 'episode': 22544, 'qtype': 'single_session', 'asked_on': '(asked on 2023/02/01)'})},
        # 2. Overlap with memory_qa_v2_pairs (episode 55555) -> MUST be excluded when exclude_v2_pairs=True!
        {'context': json.dumps(base_sessions), 'prompt': json.dumps(['What dance classes?']), 'target': 'Ballet classes', 'split': 'train',
         'meta': json.dumps({'source': 'chronicles+teacher', 'episode': 55555, 'qtype': 'single_session', 'asked_on': '(asked on 2023/02/01)'})},
        # 3. Paraphrased teacher prose (NOT verbatim in sessions) -> MUST be rejected!
        {'context': json.dumps(base_sessions), 'prompt': json.dumps(['What did I do?']), 'target': 'You practiced classical dancing.', 'split': 'train',
         'meta': json.dumps({'source': 'chronicles+teacher', 'episode': 880101, 'qtype': 'single_session', 'asked_on': '(asked on 2023/02/01)'})},
        # 4. Too long (> 6 words even if verbatim) -> MUST be rejected!
        {'context': json.dumps(base_sessions), 'prompt': json.dumps(['What did I say?']), 'target': 'As a child my parents forced me to take', 'split': 'train',
         'meta': json.dumps({'source': 'chronicles+teacher', 'episode': 880102, 'qtype': 'single_session', 'asked_on': '(asked on 2023/02/01)'})},
        # 5. Clean verbatim (1..6 words, exact case-insensitive substring) -> KEPT!
        {'context': json.dumps(base_sessions), 'prompt': json.dumps(['(asked on 2023/02/01) What dance classes?']), 'target': 'ballet classes', 'split': 'train',
         'meta': json.dumps({'source': 'chronicles+teacher', 'episode': 880103, 'qtype': 'single_session', 'asked_on': '(asked on 2023/02/01)'})},
        # 6. Clean abstention -> KEPT!
        {'context': json.dumps(base_sessions), 'prompt': json.dumps(['(asked on 2023/02/01) What bike brand?']), 'target': 'That was not mentioned in our conversations.', 'split': 'eval',
         'meta': json.dumps({'source': 'chronicles+teacher', 'episode': 880104, 'qtype': 'abstention', 'asked_on': '(asked on 2023/02/01)'})},
    ]
    pq.write_table(pa.Table.from_pylist(rows), tmp_path / 'memory_qa_s2_ua.parquet')
    pq.write_table(
        pa.table({'meta': [json.dumps({'source': 'chronicles', 'episode': 55555})]}),
        tmp_path / 'memory_qa_v2_pairs.parquet',
    )

    items, meta = bpn.load_memory_verbatim(tmp_path, exclude_v2_pairs=True)
    kept_eps = {it['episode'] for it in items}
    assert kept_eps == {880103, 880104}
    assert meta['filter_stats']['excluded_held_v3'] == 1
    assert meta['filter_stats']['excluded_v2_pairs'] == 1
    assert meta['filter_stats']['rejected_non_verbatim_or_long'] == 2
    assert meta['filter_stats']['kept_verbatim'] == 1
    assert meta['filter_stats']['kept_abstention'] == 1

    # Direct refusal if someone tries to construct a held-v3 episode directly.
    for forbidden_ep in bpn.HELD_V3_MEMORY_EPISODES:
        with pytest.raises(ValueError, match='held-v3 excluded memory episode'):
            bpn.make_memory_case(_synthetic_memory_item(episode=forbidden_ep))

    # Verify deep_neuralese vs flat_agentic structure & bare Chronicles custody key.
    verb_item = next(it for it in items if it['episode'] == 880103)
    abst_item = next(it for it in items if it['episode'] == 880104)
    deep_verb = bpn.make_memory_case(verb_item, workflow_mode='deep_neuralese', bottleneck_mode='strict_handle')
    deep_abst = bpn.make_memory_case(abst_item, workflow_mode='deep_neuralese', bottleneck_mode='strict_handle')
    flat_verb = bpn.make_memory_case(verb_item, workflow_mode='flat_agentic')
    flat_abst = bpn.make_memory_case(abst_item, workflow_mode='flat_agentic')

    assert deep_verb['source_groups'] == flat_verb['source_groups'] == ['memory-episode:chronicles:880103']
    assert deep_verb['semantics']['expected'] == 'ch-2'  # session index 2 of 8 -> chunk 2 (indices 2..3)
    assert deep_abst['semantics']['expected'] == 'not_mentioned'
    assert flat_verb['semantics']['expected'] == 'ballet classes'
    assert flat_abst['semantics']['expected'] == bpn.MEMORY_ABSTENTION_ANSWER
    assert deep_verb['semantics']['service_scopes'] == {'memory': ['adjudicate_memory/inspect_chunk.nl']}
    assert 'Ballet classes' not in json.dumps(deep_verb['semantics']['inputs'])
    assert 'readout: decision' in deep_verb['semantics']['files']['adjudicate_memory/select_chunk.nl']
    assert bpn.STRICT_MEMORY_NOTE_T in deep_verb['semantics']['files']['adjudicate_memory/inspect_chunk.nl']
    assert 'summary' not in deep_verb['semantics']['files']['adjudicate_memory/inspect_chunk.nl']


# ------------------------------------------------------------------ 5. Held-out exclusion & leakage guards

def test_verify_zero_held_overlap_fails_closed(tmp_path: Path):
    held_manifest = tmp_path / 'fake_held.json'
    held_manifest.write_text(
        json.dumps({
            'schema': 'natlang.rl-held-reservations/1',
            'groups': ['pubmedqa:99000001', 'git:acme/synth-lib', 'memory-episode:chronicles:880001'],
        }),
        encoding='utf-8',
    )
    pub_case = bpn.make_pubmed_case(_synthetic_pubmed_item('99000001'))
    repo_case = bpn.make_repo_case(_synthetic_repo_item('acme/synth-lib'))
    mem_case = bpn.make_memory_case(_synthetic_memory_item(880001))
    for bad in (pub_case, repo_case, mem_case):
        with pytest.raises(ValueError, match='overlap held_eval.training_exclusion_ids'):
            bpn.verify_zero_held_overlap([bad], held_manifest=held_manifest)


def test_load_repo_tree_enforces_eval_repos_heldout_barrier(tmp_path: Path):
    import pyarrow as pa
    import pyarrow.parquet as pq
    from tokenizers import Tokenizer
    from tokenizers.models import WordLevel
    from tokenizers.pre_tokenizers import Whitespace

    vocab = {'<unk>': 0, 'def': 1, 'foo': 2, 'pass': 3}
    tok = Tokenizer(WordLevel(vocab=vocab, unk_token='<unk>'))
    tok.pre_tokenizer = Whitespace()
    tok_path = tmp_path / 'tok.json'
    tok.save(str(tok_path))

    (tmp_path / 'eval_repos_heldout.txt').write_text('org/held-repo\n', encoding='utf-8')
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


# ------------------------------------------------------------------ 6. Live ts-host verify, smoke & runtime blindness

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
def test_live_ts_host_verify_smoke_and_blindness_all_four_families(tmp_path: Path, bottleneck_mode: str):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    repos_root, parent_sha, _ = _create_bare_git_repo_fixture(tmp_path, 'acme/validator')
    snap = bpn.read_bare_git_snapshot(
        repos_root / 'acme/validator',
        parent_sha,
        'src/validate/format.py',
        'Change sections -> columns in error message',
    )
    assert snap is not None
    loc_paths, loc_contents = snap
    loc_item = {
        'id': 'acme/validator:loc1',
        'repo': 'acme/validator',
        'group': 'git:acme/validator',
        'parent_commit': parent_sha,
        'split': 'confirm',
        'upstream_split': 'eval',
        'question': 'This repository has a bug: Change sections -> columns in validation banner. Which file and function need to change?',
        'answer_path': 'src/validate/format.py',
        'answer_function': 'src/validate/format.py::check_file_format',
        'paths': loc_paths,
        'contents_by_path': loc_contents,
    }

    pub_case = bpn.make_pubmed_case(_synthetic_pubmed_item('99000001', 'yes'), bottleneck_mode=bottleneck_mode)
    repo_tree_case = bpn.make_repo_case(_synthetic_repo_item('acme/synth-a', 0), workflow_mode='neuralese_tree', bottleneck_mode=bottleneck_mode)
    repo_flat_case = bpn.make_repo_case(_synthetic_repo_item('acme/synth-b', 1), workflow_mode='flat_agentic')
    loc_deep_case = bpn.make_repo_localisation_case(loc_item, workflow_mode='neuralese_tree', bottleneck_mode=bottleneck_mode)
    loc_flat_case = bpn.make_repo_localisation_case(loc_item, workflow_mode='flat_agentic')
    mem_deep_verb = bpn.make_memory_case(_synthetic_memory_item(880001, qtype='single_session'), workflow_mode='deep_neuralese', bottleneck_mode=bottleneck_mode)
    mem_deep_abst = bpn.make_memory_case(_synthetic_memory_item(880002, qtype='abstention'), workflow_mode='deep_neuralese', bottleneck_mode=bottleneck_mode)
    mem_flat_verb = bpn.make_memory_case(_synthetic_memory_item(880003, qtype='single_session'), workflow_mode='flat_agentic')
    mem_flat_abst = bpn.make_memory_case(_synthetic_memory_item(880004, qtype='abstention'), workflow_mode='flat_agentic')

    all_cases = [
        pub_case,
        repo_tree_case, repo_flat_case,
        loc_deep_case, loc_flat_case,
        mem_deep_verb, mem_deep_abst, mem_flat_verb, mem_flat_abst,
    ]
    jsonl_path = tmp_path / f'cases_{bottleneck_mode}.jsonl'
    bpn.jsonl_write(jsonl_path, all_cases)

    # 1. Official verify.mjs across all 4 families (deep + flat).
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
    assert summary['wrong_accepted'] == 0
    assert summary['wrong_errors'] == 0

    # 2. Official structure_smoke.mjs across all 4 families.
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
    by_id = {r['id']: r for r in smoke['results']}

    for deep_c, producer, decider in (
        (pub_case, 'inspect_section', 'render_verdict'),
        (repo_tree_case, 'inspect_subtree', 'select_subtree'),
        (loc_deep_case, 'inspect_subtree', 'select_subtree'),
        (mem_deep_verb, 'inspect_chunk', 'select_chunk'),
        (mem_deep_abst, 'inspect_chunk', 'select_chunk'),
    ):
        res = by_id[deep_c['id']]
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls'][producer] == 4
        assert res['child_calls'][decider] == 1
        assert res['neuralese_refs_in_graph'] > 0

    for flat_c in (repo_flat_case, loc_flat_case, mem_flat_verb, mem_flat_abst):
        res = by_id[flat_c['id']]
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls'] == {}

    # 3. Runtime parent-blindness enforcement across ALL 4 parent-blind services (`study`, `repo`, `memory`).
    for label, case, svc, eval_code in (
        ('pubmed', pub_case, 'study', 'return await study.read_section({ section_id: section_ids[0] });'),
        ('repo_tree', repo_tree_case, 'repo', 'return await repo.read_subtree({ subtree_id: subtree_ids[0] });'),
        ('repo_loc', loc_deep_case, 'repo', 'return await repo.read_file({ path: "src/validate/format.py" });'),
        ('memory', mem_deep_verb, 'memory', 'return await memory.read_chunk({ chunk_id: chunk_ids[0] });'),
    ):
        p = tmp_path / f'blind_{label}_{bottleneck_mode}.jsonl'
        bpn.jsonl_write(p, [case])
        res = _run_blindness_probe(node, runtime, p, eval_code, tmp_path)
        assert res['accepted'] is not True, f'{label} unexpectedly bypassed service_scopes'
        combined = '\n'.join(res['toolOutputs'])
        assert svc in combined
        assert 'callable-scope' in combined
        assert 'unavailable in this call' in combined

    # 4. Contrast: flat_agentic repo_localisation & memory_verbatim CAN call `search` + `read_*` from root!
    loc_flat_p = tmp_path / f'flat_loc_{bottleneck_mode}.jsonl'
    bpn.jsonl_write(loc_flat_p, [loc_flat_case])
    loc_res = _run_blindness_probe(
        node, runtime, loc_flat_p,
        'const hits = await repo.search({ query: "missing sections" }); return hits[0]?.path ?? "none";',
        tmp_path,
    )
    assert loc_res['accepted'] is True
    assert loc_res['value'] == 'src/validate/format.py'

    mem_flat_p = tmp_path / f'flat_mem_{bottleneck_mode}.jsonl'
    bpn.jsonl_write(mem_flat_p, [mem_flat_verb])
    mem_res = _run_blindness_probe(
        node, runtime, mem_flat_p,
        'const hits = await memory.search({ query: "Ballet classes" }); return hits.length ? "Ballet classes" : "none";',
        tmp_path,
    )
    assert mem_res['accepted'] is True
    assert mem_res['value'] == 'Ballet classes'


# ------------------------------------------------------------------ 7. Real NVMe / HDD 4-family integration test

def _require_real_datasets() -> tuple[Path, Path, Path, Path]:
    bgkit_dir = bpn.default_bgkit_tasks_dir()
    repos_dir = bpn.default_bgkit_repos_dir()
    pubmed_path = bpn.default_pubmed_path()
    tok_path = bpn.default_lfm25_tokenizer_path()
    if not pubmed_path.exists():
        pytest.skip(f'PubMedQA parquet not present at {pubmed_path}')
    if not (bgkit_dir / 'repo_tree_v6.parquet').exists() or not (bgkit_dir / 'eval_repos_heldout.txt').exists():
        pytest.skip(f'bgkit repo_tree_v6 files not present at {bgkit_dir}')
    if not (bgkit_dir / 'repo_localisation_tasks_v3.jsonl').exists() or not repos_dir.is_dir():
        pytest.skip(f'bgkit repo_localisation or bare repos not present at {bgkit_dir} / {repos_dir}')
    if not (bgkit_dir / 'memory_qa_s2_ua.parquet').exists():
        pytest.skip(f'memory_qa_s2_ua.parquet not present at {bgkit_dir}')
    if tok_path is None or not tok_path.exists():
        pytest.skip('LFM2.5 tokenizer.json not available (e.g. empty HF_HUB_CACHE)')
    return bgkit_dir, repos_dir, pubmed_path, tok_path


def test_real_bgkit_build_split_all_four_families_disjointness_and_ts_host(tmp_path: Path):
    bgkit_dir, repos_dir, pubmed_path, tok_path = _require_real_datasets()

    # Build ALL 4 families in default strict_handle + neuralese_tree + deep_neuralese mode via CLI!
    out_deep = tmp_path / 'split_all_deep'
    rc = bpn.main([
        'build-split',
        '--out', str(out_deep),
        '--train-size', '4',
        '--dev-size', '3',
        '--confirm-size', '3',
        '--bgkit-tasks-dir', str(bgkit_dir),
        '--bgkit-repos-dir', str(repos_dir),
        '--pubmed-path', str(pubmed_path),
        '--tokenizer-path', str(tok_path),
    ])
    assert rc == 0

    manifest = json.loads((out_deep / 'split.json').read_text(encoding='utf-8'))
    assert manifest['families'] == ['pubmed', 'repo_tree', 'repo_localisation', 'memory_verbatim']
    assert manifest['bottleneck_mode'] == 'strict_handle'
    assert manifest['repo_workflow_mode'] == 'neuralese_tree'
    assert manifest['memory_workflow_mode'] == 'deep_neuralese'
    assert manifest['counts'] == {'train': 16, 'dev': 12, 'confirm': 12}
    for fam in manifest['families']:
        assert manifest['family_counts'][fam] == {'train': 4, 'dev': 3, 'confirm': 3}
    assert manifest['leakage_receipt']['cross_split_group_overlap'] == 0
    assert manifest['leakage_receipt']['heldout_repos_in_train_or_dev'] == 0
    assert manifest['leakage_receipt']['held_v3_memory_episodes_excluded'] == sorted(bpn.HELD_V3_MEMORY_EPISODES)
    assert manifest['held_exclusion']['verified'] is True
    assert manifest['held_exclusion']['overlap_count'] == 0
    assert manifest['provenance']['repo_tree']['skipped_bug_loc_stem_leak'] > 0
    assert manifest['provenance']['repo_localisation']['filter_stats']['skipped_multi_target'] > 0
    assert manifest['provenance']['repo_localisation']['filter_stats']['skipped_stem_leak'] > 0
    assert manifest['provenance']['memory_verbatim']['filter_stats']['rejected_non_verbatim_or_long'] > 0

    # Verify strict custody keys & split disjointness across all emitted JSONL rows.
    heldout_repos = bpn.load_heldout_repo_names(bgkit_dir)
    groups_by_split: dict[str, set[str]] = {}
    for sp in ('train', 'dev', 'confirm'):
        rows = [json.loads(line) for line in (out_deep / sp / 'cases.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
        groups_by_split[sp] = {r['curriculum']['split_group'] for r in rows}
        for r in rows:
            assert r['source_groups'] == [r['curriculum']['split_group']]
            meta = r['curriculum']['external']['bgkit_privileged']
            fam = meta['family']
            if fam in ('repo_tree', 'repo_localisation'):
                assert r['curriculum']['split_group'] == f'git:{meta["repo"]}'
                if sp in ('train', 'dev'):
                    assert meta['repo'] not in heldout_repos
                else:
                    assert meta['repo'] in heldout_repos
            elif fam == 'memory_verbatim':
                assert r['curriculum']['split_group'] == f'memory-episode:chronicles:{meta["episode"]}'
                assert int(meta['episode']) not in bpn.HELD_V3_MEMORY_EPISODES
            elif fam == 'pubmed':
                assert r['curriculum']['split_group'] == f'pubmedqa:{meta["pubid"]}'
    assert not (groups_by_split['train'] & groups_by_split['dev'])
    assert not (groups_by_split['train'] & groups_by_split['confirm'])
    assert not (groups_by_split['dev'] & groups_by_split['confirm'])

    # Build flat_agentic splits for repo_localisation + memory_verbatim too.
    out_flat = tmp_path / 'split_flat'
    flat_manifest = bpn.build_split(
        out_flat,
        families=('repo_localisation', 'memory_verbatim'),
        repo_workflow_mode='flat_agentic',
        memory_workflow_mode='flat_agentic',
        train_size=3,
        dev_size=3,
        confirm_size=3,
        bgkit_tasks_dir=bgkit_dir,
        bgkit_repos_dir=repos_dir,
    )
    assert flat_manifest['counts'] == {'train': 6, 'dev': 6, 'confirm': 6}
    assert flat_manifest['held_exclusion']['verified'] is True

    # Live verify.mjs + structure_smoke.mjs on BOTH real confirm splits!
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if node and runtime:
        for label, sample_path, expected_count in (
            ('deep', out_deep / 'confirm' / 'cases.jsonl', 12),
            ('flat', out_flat / 'confirm' / 'cases.jsonl', 6),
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
            if label == 'deep':
                for res in srep['results']:
                    assert res['neuralese_refs_in_graph'] > 0
