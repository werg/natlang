"""Shared ephemeral living-domain copy, structured externalization dropout, and parallel arena helpers.

Deep-copying immutable binary adaptation directories (``.natlang/weights``,
``.natlang/meta-bank``, ``.natlang/hkb``) on every concurrent RL episode or
evaluation arm duplicates hundreds of megabytes of ``.nnt`` / ``.safetensors``
weights per rollout.  This helper copies mutable domain files (``SKILL.md``,
``.nl``, ``.ts``, ``.natlang/kb``, ``.natlang/exclusions.json``) into an
isolated directory while symlinking read-only binary adaptation directories.

It also provides two anti-burn-in mechanisms shared across Online RL and
``natlang evolve``:
  1. **Structured Externalization Dropout** (group-level deterministic so all
     attempts in a GRPO group compete fairly on the exact same masked view):
       - ``full`` (50%): full codebase + Layer-1 KB + differentiable adapters/HKB
       - ``partial`` (20%): drop ~40% of packages and ~40% of KB entries
       - ``channel_codebase_only`` (8%): keep packages + adapters, empty Layer-1 KB
       - ``channel_kb_only`` (7%): keep Layer-1 KB + HKB, remove packages
       - ``cold_start`` (15%): clean empty domain (0 packages, 0 KB, 0 adapters)
  2. **Parallel Independently-Evolving Codebases ("Tri-Arena")**:
     Maintain multiple independent living codebases (e.g. ``alpha``, ``beta``,
     ``gamma``) per domain, partition single-epoch task streams round-robin
     across them, and sample across all arenas during RL so the policy learns
     general codebase/memory usage instead of memorizing one repo's names.
"""

from __future__ import annotations

import hashlib
import json
import os
import random
import shutil
from pathlib import Path
from typing import Any, Sequence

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

# Cumulative probability schedule for group-level structured externalization dropout.
DROPOUT_SCHEDULE: tuple[tuple[str, float], ...] = (
    ('full', 0.50),
    ('partial', 0.70),
    ('channel_codebase_only', 0.78),
    ('channel_kb_only', 0.85),
    ('cold_start', 1.00),
)

VALID_DROPOUT_MODES: frozenset[str] = frozenset(mode for mode, _ in DROPOUT_SCHEDULE)

DEFAULT_ARENA_NAMES: tuple[str, ...] = ('alpha', 'beta', 'gamma', 'delta', 'epsilon')


def default_arenas_root() -> Path:
    """Resolve the default local root for parallel evolve arenas via logical path config."""
    try:
        from natlang_neuralese.common.paths import root as logical_root

        return (logical_root('data_nvme') / 'evolve-arenas').resolve()
    except Exception:
        return (Path.home() / 'data' / 'evolve-arenas').resolve()


def _deterministic_rng(seed_key: str) -> random.Random:
    digest = hashlib.sha256(seed_key.encode('utf-8')).digest()
    return random.Random(int.from_bytes(digest[:8], 'big'))


def choose_group_dropout_mode(seed_key: str, *, enabled: bool = True) -> str:
    """Deterministically pick one structured externalization dropout mode for an RL group."""
    if not enabled:
        return 'full'
    rng = _deterministic_rng(f'dropout-mode::{seed_key}')
    u = rng.random()
    for mode, cutoff in DROPOUT_SCHEDULE:
        if u < cutoff:
            return mode
    return 'full'


def _clear_packages_dir(domain_dir: Path) -> int:
    pkgs_dir = domain_dir / 'packages'
    if not pkgs_dir.is_dir():
        return 0
    removed = 0
    for child in sorted(pkgs_dir.iterdir()):
        if child.is_symlink() or child.is_file():
            child.unlink()
            removed += 1
        elif child.is_dir():
            shutil.rmtree(child)
            removed += 1
    return removed


def _remove_adaptation_links(domain_dir: Path) -> None:
    candidate_bases: list[Path] = [domain_dir]
    pkgs_dir = domain_dir / 'packages'
    if pkgs_dir.is_dir():
        candidate_bases.extend(p for p in sorted(pkgs_dir.iterdir()) if p.is_dir())
    for base in candidate_bases:
        nl = base / '.natlang'
        if not nl.is_dir():
            continue
        for sub in HEAVY_ADAPTATION_SUBDIRS:
            target = nl / sub
            if target.is_symlink() or target.is_file():
                target.unlink()
            elif target.is_dir():
                shutil.rmtree(target)


def _rewrite_kb_store(
    domain_dir: Path,
    *,
    keep_fn: Any,
) -> tuple[int, int]:
    """Filter `.natlang/kb/store.json` entries in place on an ephemeral copy; returns (kept, dropped)."""
    store_path = domain_dir / '.natlang' / 'kb' / 'store.json'
    if not store_path.is_file():
        return 0, 0
    try:
        raw = json.loads(store_path.read_text(encoding='utf-8'))
    except Exception:
        return 0, 0
    if isinstance(raw, list):
        kept = [e for i, e in enumerate(raw) if keep_fn(i, e)]
        dropped = len(raw) - len(kept)
        store_path.write_text(json.dumps(kept, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        return len(kept), dropped
    if isinstance(raw, dict) and isinstance(raw.get('entries'), list):
        entries = raw['entries']
        kept = [e for i, e in enumerate(entries) if keep_fn(i, e)]
        dropped = len(entries) - len(kept)
        updated = dict(raw)
        updated['entries'] = kept
        store_path.write_text(json.dumps(updated, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        return len(kept), dropped
    return 0, 0


def apply_externalization_dropout(
    domain_dir: Path,
    *,
    mode: str,
    seed_key: str,
    partial_drop_frac: float = 0.40,
) -> dict[str, Any]:
    """Apply structured externalization dropout in place to an **ephemeral** domain copy."""
    if mode not in VALID_DROPOUT_MODES:
        raise ValueError(f'Unknown dropout mode {mode!r}; expected one of {sorted(VALID_DROPOUT_MODES)}')
    pkgs_dir = domain_dir / 'packages'
    pkg_dirs = [p for p in sorted(pkgs_dir.iterdir()) if p.is_dir()] if pkgs_dir.is_dir() else []

    if mode == 'full':
        kept_kb, dropped_kb = _rewrite_kb_store(domain_dir, keep_fn=lambda _i, _e: True)
        return {
            'mode': mode,
            'packages_kept': len(pkg_dirs),
            'packages_dropped': 0,
            'kb_entries_kept': kept_kb,
            'kb_entries_dropped': dropped_kb,
            'adaptation_kept': True,
        }

    if mode == 'cold_start':
        removed_pkgs = _clear_packages_dir(domain_dir)
        kept_kb, dropped_kb = _rewrite_kb_store(domain_dir, keep_fn=lambda _i, _e: False)
        _remove_adaptation_links(domain_dir)
        return {
            'mode': mode,
            'packages_kept': 0,
            'packages_dropped': removed_pkgs,
            'kb_entries_kept': kept_kb,
            'kb_entries_dropped': dropped_kb,
            'adaptation_kept': False,
        }

    if mode == 'channel_codebase_only':
        kept_kb, dropped_kb = _rewrite_kb_store(domain_dir, keep_fn=lambda _i, _e: False)
        return {
            'mode': mode,
            'packages_kept': len(pkg_dirs),
            'packages_dropped': 0,
            'kb_entries_kept': kept_kb,
            'kb_entries_dropped': dropped_kb,
            'adaptation_kept': True,
        }

    if mode == 'channel_kb_only':
        removed_pkgs = _clear_packages_dir(domain_dir)
        kept_kb, dropped_kb = _rewrite_kb_store(domain_dir, keep_fn=lambda _i, _e: True)
        return {
            'mode': mode,
            'packages_kept': 0,
            'packages_dropped': removed_pkgs,
            'kb_entries_kept': kept_kb,
            'kb_entries_dropped': dropped_kb,
            'adaptation_kept': True,
        }

    # mode == 'partial': deterministically drop ~partial_drop_frac of packages and KB entries.
    rng = _deterministic_rng(f'partial-drop::{seed_key}')
    drop_frac = max(0.0, min(0.9, float(partial_drop_frac)))
    dropped_pkgs = 0
    if len(pkg_dirs) >= 2:
        n_drop_pkg = max(1, int(round(len(pkg_dirs) * drop_frac)))
        n_drop_pkg = min(n_drop_pkg, len(pkg_dirs) - 1)
        to_drop = set(rng.sample([p.name for p in pkg_dirs], k=n_drop_pkg))
        for p in pkg_dirs:
            if p.name in to_drop:
                shutil.rmtree(p)
                dropped_pkgs += 1

    kb_rng = _deterministic_rng(f'partial-kb::{seed_key}')
    kept_kb, dropped_kb = _rewrite_kb_store(
        domain_dir,
        keep_fn=lambda _i, _e: kb_rng.random() >= drop_frac,
    )
    return {
        'mode': mode,
        'packages_kept': len(pkg_dirs) - dropped_pkgs,
        'packages_dropped': dropped_pkgs,
        'kb_entries_kept': kept_kb,
        'kb_entries_dropped': dropped_kb,
        'adaptation_kept': True,
    }


def init_parallel_arenas(
    domain_name: str,
    *,
    primary_domain: Path,
    arenas_root: Path | None = None,
    count: int = 3,
    arena_names: Sequence[str] = DEFAULT_ARENA_NAMES,
) -> list[Path]:
    """Ensure ``count`` independent living codebase arenas exist for ``domain_name``.

    Arena 0 is always ``primary_domain`` (the flagship tracked codebase, e.g. ``alpha``).
    Arenas 1..count-1 live under ``<arenas_root>/<domain_name>/<arena_name>`` and start from
    clean blank slates (empty ``packages/`` and empty ``.natlang/kb/store.json``) sharing only
    the domain manifest (``natlang.json``) and held-out ``exclusions.json`` so each codebase
    evolves its own independent abstractions, package layout, helpers, and KB memories.
    """
    n = max(1, int(count))
    primary = Path(primary_domain).resolve()
    result: list[Path] = [primary]
    if n == 1:
        return result

    root = Path(arenas_root).expanduser().resolve() if arenas_root is not None else default_arenas_root()
    domain_arenas_dir = root / domain_name
    domain_arenas_dir.mkdir(parents=True, exist_ok=True)

    primary_manifest = primary / 'natlang.json'
    primary_excl = primary / '.natlang' / 'exclusions.json'
    names = list(arena_names)
    while len(names) < n:
        names.append(f'arena-{len(names) + 1}')

    for idx in range(1, n):
        aname = names[idx]
        adir = domain_arenas_dir / aname
        if not (adir / 'natlang.json').is_file():
            (adir / 'packages').mkdir(parents=True, exist_ok=True)
            (adir / '.natlang' / 'kb').mkdir(parents=True, exist_ok=True)
            if primary_manifest.is_file():
                shutil.copy2(primary_manifest, adir / 'natlang.json')
            else:
                (adir / 'natlang.json').write_text(
                    json.dumps({'name': domain_name, 'version': '0.1.0'}, indent=2) + '\n',
                    encoding='utf-8',
                )
            if primary_excl.is_file():
                shutil.copy2(primary_excl, adir / '.natlang' / 'exclusions.json')
            store_path = adir / '.natlang' / 'kb' / 'store.json'
            if not store_path.is_file():
                store_path.write_text(
                    json.dumps(
                        {
                            'schema': 'natlang.project-kb/1',
                            'updatedAt': '2026-12-20T00:00:00.000Z',
                            'entries': [],
                        },
                        indent=2,
                    )
                    + '\n',
                    encoding='utf-8',
                )
            meta_path = adir / '.natlang' / 'arena.json'
            meta_path.write_text(
                json.dumps(
                    {
                        'schema': 'natlang.evolve-arena/v1',
                        'domain': domain_name,
                        'arena': aname,
                        'arena_index': idx,
                        'primary_domain': str(primary),
                    },
                    indent=2,
                )
                + '\n',
                encoding='utf-8',
            )
        result.append(adir.resolve())
    return result


def resolve_arena_domain_pool(
    primary_domain: Path,
    *,
    explicit_pool: Sequence[Path] = (),
    arenas_root: Path | None = None,
) -> list[Path]:
    """Discover all active living codebase arenas for ``primary_domain`` (always primary first)."""
    primary = Path(primary_domain).resolve()
    seen: set[Path] = set()
    pool: list[Path] = []

    def _add(p: Path) -> None:
        rp = p.resolve()
        if rp not in seen and rp.is_dir() and (rp / 'natlang.json').is_file():
            seen.add(rp)
            pool.append(rp)

    _add(primary)
    for ep in explicit_pool:
        _add(Path(ep))

    root = Path(arenas_root).expanduser().resolve() if arenas_root is not None else default_arenas_root()
    sibling_dir = root / primary.name
    if sibling_dir.is_dir():
        for child in sorted(sibling_dir.iterdir()):
            if child.is_dir():
                _add(child)
    return pool if pool else [primary]


def choose_arena_for_group(pool: Sequence[Path], seed_key: str) -> Path:
    """Deterministically select one living arena from ``pool`` for an RL group."""
    if not pool:
        raise ValueError('arena pool must be non-empty')
    if len(pool) == 1:
        return Path(pool[0])
    rng = _deterministic_rng(f'arena-select::{seed_key}')
    return Path(pool[rng.randrange(len(pool))])


def partition_tasks_round_robin(tasks: Sequence[Any], num_arenas: int) -> list[list[Any]]:
    """Split a single-epoch task sequence strictly round-robin across ``num_arenas`` disjoint slices."""
    n = max(1, int(num_arenas))
    buckets: list[list[Any]] = [[] for _ in range(n)]
    for i, task in enumerate(tasks):
        buckets[i % n].append(task)
    return buckets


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
    dropout_mode: str = 'full',
    dropout_seed: str = '',
    partial_drop_frac: float = 0.40,
) -> Path:
    """Clone a living domain for an isolated RL/eval run without duplicating binary weights.

    When ``dropout_mode != 'full'``, applies structured externalization dropout cleanly to the
    isolated copy (never mutating ``src_domain``).
    """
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
    if include_adaptation and dropout_mode != 'cold_start':
        _symlink_adaptation_dirs(src_resolved, dst_path)
    if dropout_mode != 'full':
        apply_externalization_dropout(
            dst_path,
            mode=dropout_mode,
            seed_key=dropout_seed or str(dst_path),
            partial_drop_frac=partial_drop_frac,
        )
    return dst_path
