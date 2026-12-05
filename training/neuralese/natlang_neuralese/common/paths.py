"""Logical deployment roots shared by scripts and the training package.

Resolution order per root: ``NATLANG_<ROOT>`` (upper case), then the local
``machine.toml`` profile, then checkout/home-relative defaults. The profile lives
outside Git; recorded corpus and checkpoint paths remain historical provenance.
"""
from __future__ import annotations

import os
from pathlib import Path

_REPO = Path(__file__).resolve().parents[4]
_DATA = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))).expanduser() / "natlang"
DEFAULTS: dict[str, str] = {
    "repo": str(_REPO),
    "models": str(_DATA / "models"),
    "data_nvme": str(_DATA / "data"),
    "data_hdd": str(_DATA / "bulk"),
    "archive": str(_DATA / "archive"),
    "llama_cpp": str(_REPO / "vendor" / "llama.cpp"),
    # Optional sibling checkout used by compiler/hkb_dependency.py.
    "hindsight_kb": str(_REPO.parent / "hindsight-kb"),
}

PROFILE_ENV = "NATLANG_MACHINE_TOML"


def profile_path() -> Path:
    override = os.environ.get(PROFILE_ENV)
    return Path(override).expanduser() if override else Path.home() / ".config" / "natlang" / "machine.toml"


def machine_profile(*, strict: bool = False) -> dict:
    """Local roots and hardware policy; strict readers fail rather than weaken a safety setting."""
    path = profile_path()
    try:
        document = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return {}
    except OSError as error:
        if strict:
            raise ValueError(f"cannot read machine configuration {path}: {error}") from error
        return {}
    # The standalone ledger must remain usable without optional dependencies when
    # no machine profile exists. A present profile must never be silently skipped.
    try:
        import tomllib
    except ModuleNotFoundError:
        try:
            import tomli as tomllib
        except ModuleNotFoundError as error:
            raise ValueError(
                f"cannot read machine configuration {path}: use Python 3.11 or newer, "
                "or install tomli for Python 3.10"
            ) from error
    try:
        return tomllib.loads(document)
    except tomllib.TOMLDecodeError as error:
        if strict:
            raise ValueError(f"cannot read machine configuration {path}: {error}") from error
        return {}


def _profile() -> dict[str, str]:
    data = machine_profile()
    roots = data.get("roots", data)
    if not isinstance(roots, dict):
        return {}
    return {k: v for k, v in roots.items() if isinstance(v, str)}


def root(name: str) -> Path:
    """Directory for a logical root. Resolving a root does not create it or move data."""
    if name not in DEFAULTS:
        raise KeyError(f"unknown logical root {name!r}; known: {sorted(DEFAULTS)}")
    value = os.environ.get(f"NATLANG_{name.upper()}") or _profile().get(name) or DEFAULTS[name]
    return Path(value).expanduser()


def resolve(name: str, *relative: str) -> Path:
    """``root(name) / relative...``."""
    return root(name).joinpath(*relative)


def resolve_str(name: str, *relative: str) -> str:
    return str(resolve(name, *relative))
