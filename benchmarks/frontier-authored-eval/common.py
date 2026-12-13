"""Shared utilities, constants, provenance helpers, and failure-taxonomy definitions."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import math
from pathlib import Path
import subprocess
import sys
from types import ModuleType
from typing import Any

BENCHMARK_ROOT = Path(__file__).resolve().parent
REPO_ROOT = BENCHMARK_ROOT.parents[1]
_NEURALESE_ROOT = REPO_ROOT / "training" / "neuralese"
if str(_NEURALESE_ROOT) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_ROOT))

from natlang_neuralese.common.hashing import sha256_file_hex as sha256_file
from natlang_neuralese.common.jsonio import write_json_durable
SUITES_DIR = BENCHMARK_ROOT / "suites"
PACKS_DIR = BENCHMARK_ROOT / "packs"

SUITE_NAMES: tuple[str, ...] = (
    "invoice_triage",
    "incident_triage",
    "catalog_clean",
    "policy_gate",
)

FAILURE_CATEGORIES: tuple[str, ...] = (
    "schema_type_rejection",
    "decision_miscalibration",
    "semantic_error",
    "verifier_rejection",
    "timeout_crash",
)

EXCLUDED_FREEZE_DIRS: frozenset[str] = frozenset({
    "docs",
    "node_modules",
    ".natlang",
    ".git",
    "__pycache__",
    ".pytest_cache",
})

EXCLUDED_FREEZE_FILES: frozenset[str] = frozenset({
    "BRIEF.md",
    "dev_fixtures.json",
    "check_dev.py",
    ".codex_last_attempt1.txt",
    ".codex_last_repair1.txt",
})


def git_info(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    """Return current git commit and dirty state without raising."""
    try:
        commit = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=str(repo_root), text=True
        ).strip()
        dirty = bool(
            subprocess.check_output(
                ["git", "status", "--porcelain"], cwd=str(repo_root), text=True
            ).strip()
        )
        return {"git_commit": commit, "git_dirty": dirty}
    except Exception as exc:
        return {"git_commit": "unknown", "git_dirty": None, "git_error": str(exc)}


def compute_program_sha256(program_dir: Path) -> str:
    """Compute a deterministic SHA-256 digest over all source files in `program_dir`."""
    h = hashlib.sha256()
    root = program_dir.resolve()
    files: list[Path] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel_parts = path.relative_to(root).parts
        if any(part in EXCLUDED_FREEZE_DIRS for part in rel_parts):
            continue
        files.append(path)
    for path in files:
        rel = path.relative_to(root).as_posix()
        h.update(rel.encode("utf-8"))
        h.update(b"\0")
        h.update(path.read_bytes())
        h.update(b"\0")
    return h.hexdigest()


def percentile(values: list[float], pct: float) -> float:
    """Nearest-rank percentile over a list of floats."""
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, math.ceil((pct / 100.0) * len(ordered)) - 1))
    return round(ordered[idx], 4)


def suite_dir(suite_name: str, suites_root: Path = SUITES_DIR) -> Path:
    """Resolve and validate a suite directory."""
    if suite_name not in SUITE_NAMES:
        raise ValueError(f"Unknown suite {suite_name!r}; expected one of {SUITE_NAMES}")
    path = suites_root / suite_name
    if not path.is_dir():
        raise FileNotFoundError(f"Suite directory not found: {path}")
    return path


def load_suite_verifier(suite_name: str, suites_root: Path = SUITES_DIR) -> ModuleType:
    """Dynamically load a suite's `verify.py` module."""
    vpath = suite_dir(suite_name, suites_root) / "verify.py"
    if not vpath.is_file():
        raise FileNotFoundError(f"Missing verifier for suite {suite_name}: {vpath}")
    mod_name = f"frontier_authored_eval_verify_{suite_name}"
    spec = importlib.util.spec_from_file_location(mod_name, str(vpath))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load verifier spec from {vpath}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    write_json_durable(path, data)


write_json = save_json
