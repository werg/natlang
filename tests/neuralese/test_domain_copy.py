"""Tests for shared ephemeral living-domain copy, structured externalization dropout, and parallel arenas."""

from __future__ import annotations

import json
from pathlib import Path

from natlang_neuralese.common.domain_copy import (
    choose_arena_for_group,
    choose_group_dropout_mode,
    copy_domain_for_ephemeral_run,
    init_parallel_arenas,
    partition_tasks_round_robin,
    resolve_arena_domain_pool,
)


def _make_rich_domain(root: Path, name: str = 'software-engineering') -> Path:
    src = root / name
    (src / '.natlang' / 'kb').mkdir(parents=True)
    (src / 'natlang.json').write_text(json.dumps({'name': name}) + '\n', encoding='utf-8')
    entries = [{'id': f'kb_{i}', 'text': f'lesson {i}'} for i in range(10)]
    (src / '.natlang' / 'kb' / 'store.json').write_text(
        json.dumps({'schema': 'natlang.project-kb/1', 'updatedAt': '2026-12-20T00:00:00.000Z', 'entries': entries}),
        encoding='utf-8',
    )
    (src / '.natlang' / 'exclusions.json').write_text('{"excludedIds": ["held_1"]}\n', encoding='utf-8')
    (src / '.natlang' / 'meta-bank').mkdir(parents=True)
    (src / '.natlang' / 'meta-bank' / 'shared_basis_fp32.safetensors').write_bytes(b'basis')
    for pkg in ('dev-git', 'lang-python', 'lang-bash', 'build-c-cpp', 'net-http'):
        pkg_weights = src / 'packages' / pkg / '.natlang' / 'weights' / 'artifacts'
        pkg_weights.mkdir(parents=True)
        (pkg_weights / 'adapter.nnt').write_bytes(b'nnt-bytes')
        (src / 'packages' / pkg / 'SKILL.md').write_text(f'# {pkg} skill\n', encoding='utf-8')
    return src


def test_copy_domain_symlinks_heavy_adaptation_dirs(tmp_path: Path) -> None:
    src = _make_rich_domain(tmp_path, 'src-domain')

    dst = tmp_path / 'dst-domain'
    copy_domain_for_ephemeral_run(src, dst, include_adaptation=True)

    # Mutable files are real isolated copies.
    assert (dst / '.natlang' / 'kb' / 'store.json').is_file()
    assert not (dst / '.natlang' / 'kb' / 'store.json').is_symlink()
    assert (dst / 'packages' / 'dev-git' / 'SKILL.md').read_text(encoding='utf-8') == '# dev-git skill\n'

    # Heavy read-only binary dirs are symlinked rather than deep-copied.
    dst_weights = dst / 'packages' / 'dev-git' / '.natlang' / 'weights'
    dst_meta = dst / '.natlang' / 'meta-bank'
    assert dst_weights.is_symlink()
    assert dst_meta.is_symlink()
    assert (dst_weights / 'artifacts' / 'adapter.nnt').read_bytes() == b'nnt-bytes'
    assert (dst_meta / 'shared_basis_fp32.safetensors').read_bytes() == b'basis'

    # Stripping adaptation omits the symlinks cleanly.
    dst_stripped = tmp_path / 'dst-stripped'
    copy_domain_for_ephemeral_run(src, dst_stripped, include_adaptation=False)
    assert not (dst_stripped / 'packages' / 'dev-git' / '.natlang' / 'weights').exists()
    assert not (dst_stripped / '.natlang' / 'meta-bank').exists()


def test_structured_externalization_dropout_modes_and_group_determinism(tmp_path: Path) -> None:
    src = _make_rich_domain(tmp_path)

    # 1. Partial dropout is deterministic per group seed and never mutates src.
    p1 = copy_domain_for_ephemeral_run(src, tmp_path / 'p1', dropout_mode='partial', dropout_seed='g1')
    p2 = copy_domain_for_ephemeral_run(src, tmp_path / 'p2', dropout_mode='partial', dropout_seed='g1')
    p1_pkgs = sorted(p.name for p in (p1 / 'packages').iterdir())
    p2_pkgs = sorted(p.name for p in (p2 / 'packages').iterdir())
    assert p1_pkgs == p2_pkgs
    assert 0 < len(p1_pkgs) < 5
    kb1 = json.loads((p1 / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))['entries']
    kb2 = json.loads((p2 / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))['entries']
    assert kb1 == kb2
    assert len(kb1) < 10

    # 2. channel_codebase_only keeps packages + meta-bank, empties Layer-1 KB.
    cb = copy_domain_for_ephemeral_run(src, tmp_path / 'cb', dropout_mode='channel_codebase_only', dropout_seed='g2')
    assert len(list((cb / 'packages').iterdir())) == 5
    assert json.loads((cb / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))['entries'] == []
    assert (cb / '.natlang' / 'meta-bank').is_symlink()

    # 3. channel_kb_only keeps Layer-1 KB, removes packages.
    kbo = copy_domain_for_ephemeral_run(src, tmp_path / 'kbo', dropout_mode='channel_kb_only', dropout_seed='g3')
    assert list((kbo / 'packages').iterdir()) == []
    assert len(json.loads((kbo / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))['entries']) == 10

    # 4. cold_start strips packages, KB, and binary adaptation symlinks.
    cold = copy_domain_for_ephemeral_run(src, tmp_path / 'cold', dropout_mode='cold_start', dropout_seed='g4')
    assert list((cold / 'packages').iterdir()) == []
    assert json.loads((cold / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))['entries'] == []
    assert not (cold / '.natlang' / 'meta-bank').exists()

    # Source domain remains completely untouched.
    assert len(list((src / 'packages').iterdir())) == 5
    assert len(json.loads((src / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))['entries']) == 10

    # Distribution hits all 5 modes across 200 seeds, and disabled always returns 'full'.
    modes = {choose_group_dropout_mode(f'seed-{i}', enabled=True) for i in range(200)}
    assert modes == {'full', 'partial', 'channel_codebase_only', 'channel_kb_only', 'cold_start'}
    assert all(choose_group_dropout_mode(f'seed-{i}', enabled=False) == 'full' for i in range(20))


def test_parallel_arenas_init_discovery_and_round_robin_partition(tmp_path: Path) -> None:
    primary = _make_rich_domain(tmp_path / 'repo' / 'domains', 'software-engineering')
    arenas_root = tmp_path / 'arenas'

    arenas = init_parallel_arenas(
        'software-engineering',
        primary_domain=primary,
        arenas_root=arenas_root,
        count=3,
    )
    assert len(arenas) == 3
    assert arenas[0] == primary.resolve()
    assert arenas[1].name == 'beta'
    assert arenas[2].name == 'gamma'
    # Sibling arenas start blank (0 packages, empty KB) while preserving exclusions.json.
    for sib in arenas[1:]:
        assert (sib / 'natlang.json').is_file()
        assert list((sib / 'packages').iterdir()) == []
        kb_obj = json.loads((sib / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))
        assert kb_obj['schema'] == 'natlang.project-kb/1'
        assert kb_obj['entries'] == []
        assert 'held_1' in (sib / '.natlang' / 'exclusions.json').read_text(encoding='utf-8')

    pool = resolve_arena_domain_pool(primary, arenas_root=arenas_root)
    assert pool == arenas
    picked = {choose_arena_for_group(pool, f'step-1-task-{i}') for i in range(30)}
    assert picked == set(arenas)

    tasks = [{'id': f't{i}'} for i in range(10)]
    slices = partition_tasks_round_robin(tasks, 3)
    assert [len(s) for s in slices] == [4, 3, 3]
    flat_ids = [t['id'] for s in slices for t in s]
    assert len(flat_ids) == len(set(flat_ids)) == 10
