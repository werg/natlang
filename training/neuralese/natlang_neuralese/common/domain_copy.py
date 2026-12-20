"""Shared ephemeral living-domain copy helper.

Deep-copying immutable binary adaptation directories (``.natlang/weights``,
``.natlang/meta-bank``, ``.natlang/hkb``) on every concurrent RL episode or
evaluation arm duplicates hundreds of megabytes of ``.nnt`` / ``.safetensors``
weights per rollout.  This helper copies mutable domain files (``SKILL.md``,
``.nl``, ``.ts``, ``.natlang/kb``, ``.natlang/exclusions.json``) into an
isolated directory while symlinking read-only binary adaptation directories.
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path

HEAVY_ADAPTATION_SUBDIRS: frozenset[str] = frozenset({'weights', 'meta-bank', 'hkb'})

DEFAULT_IGNORE_PATTERNS: tuple[str, ...] = (
    '.git',
    'node_modules',
    'dist',
    'package_train_episodes.jsonl',
    'chains_train.pkl',
    '*.jsonl.tmp',
    '*.nnt',
    '*.safetensors',
)


def _ignore_for_ephemeral_copy(src_dir: str, names: list[str]) -> set[str]:
    ignored: set[str] = set()
    p = Path(src_dir)
    if p.name == '.natlang':
        for sub in HEAVY_ADAPTATION_SUBDIRS:
            if sub in names:
                ignored.add(sub)
    for name in names:
        if (
            name in ('.git', 'node_modules', 'dist', 'package_train_episodes.jsonl', 'chains_train.pkl')
            or name.endswith('.jsonl.tmp')
            or name.endswith('.nnt')
            or name.endswith('.safetensors')
        ):
            ignored.add(name)
    return ignored


def _symlink_adaptation_dirs(src_root: Path, dst_root: Path) -> None:
    """Symlink read-only binary adaptation dirs from ``src_root`` into ``dst_root``."""
    candidate_bases: list[tuple[Path, Path]] = [(src_root, dst_root)]
    src_pkgs = src_root / 'packages'
    if src_pkgs.is_dir():
        for pkg in sorted(src_pkgs.iterdir()):
            if pkg.is_dir():
                candidate_bases.append((pkg, dst_root / 'packages' / pkg.name))

    for s_base, d_base in candidate_bases:
        s_nl = s_base / '.natlang'
        if not s_nl.is_dir():
            continue
        for sub in HEAVY_ADAPTATION_SUBDIRS:
            s_sub = s_nl / sub
            if not s_sub.exists():
                continue
            d_nl = d_base / '.natlang'
            d_nl.mkdir(parents=True, exist_ok=True)
            d_sub = d_nl / sub
            if d_sub.is_symlink() or d_sub.exists():
                if d_sub.is_symlink() or d_sub.is_file():
                    d_sub.unlink()
                else:
                    shutil.rmtree(d_sub)
            os.symlink(str(s_sub.resolve()), str(d_sub), target_is_directory=s_sub.is_dir())


def copy_domain_for_ephemeral_run(
    src_domain: Path,
    dst_domain: Path,
    *,
    include_adaptation: bool = True,
) -> Path:
    """Clone a living domain for an isolated RL/eval run without duplicating binary weights."""
    src_resolved = Path(src_domain).resolve()
    dst_path = Path(dst_domain)
    if not src_resolved.is_dir():
        return src_resolved
    if dst_path.exists():
        shutil.rmtree(dst_path)
    shutil.copytree(
        src_resolved,
        dst_path,
        symlinks=True,
        ignore=_ignore_for_ephemeral_copy,
    )
    if include_adaptation:
        _symlink_adaptation_dirs(src_resolved, dst_path)
    return dst_path
