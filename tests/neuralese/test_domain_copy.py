"""Tests for shared ephemeral living-domain copy helper."""

from __future__ import annotations

from pathlib import Path

from natlang_neuralese.common.domain_copy import copy_domain_for_ephemeral_run


def test_copy_domain_symlinks_heavy_adaptation_dirs(tmp_path: Path) -> None:
    src = tmp_path / 'src-domain'
    (src / '.natlang' / 'kb').mkdir(parents=True)
    (src / '.natlang' / 'kb' / 'store.json').write_text('{"entries":[]}', encoding='utf-8')
    (src / '.natlang' / 'meta-bank').mkdir(parents=True)
    (src / '.natlang' / 'meta-bank' / 'shared_basis_fp32.safetensors').write_bytes(b'basis')
    pkg_weights = src / 'packages' / 'dev-git' / '.natlang' / 'weights' / 'artifacts'
    pkg_weights.mkdir(parents=True)
    (pkg_weights / 'adapter.nnt').write_bytes(b'nnt-bytes')
    (src / 'packages' / 'dev-git' / 'SKILL.md').write_text('# git skill\n', encoding='utf-8')

    dst = tmp_path / 'dst-domain'
    copy_domain_for_ephemeral_run(src, dst, include_adaptation=True)

    # Mutable files are real isolated copies.
    assert (dst / '.natlang' / 'kb' / 'store.json').is_file()
    assert not (dst / '.natlang' / 'kb' / 'store.json').is_symlink()
    assert (dst / 'packages' / 'dev-git' / 'SKILL.md').read_text(encoding='utf-8') == '# git skill\n'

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
