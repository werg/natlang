#!/usr/bin/env python3
"""Fast 3-check Verifier Admission Gate for newly ingested evolve / RL task specs.

Validates candidate task specs before RL admission with three fast, deterministic checks:
  1. Static schema & spoiler/leakage check:
     - Validates required task ID, prompt/instruction, and verifier fields.
     - Enforces fail-closed held-out exclusion (task IDs, source groups, families, non-train splits).
     - Detects ground-truth / reference patch / secret spoilers in the prompt or workspace files,
       and hidden verifier files leaked into the mutable workspace.
  2. Empty / no-op submission check:
     - Runs the task verifier against an unmodified workspace / empty submission and requires score == 0
       (fail verification). Any task that passes with no work is rejected as ``empty_submission_passes``.
  3. Reference / oracle check + degenerate / exploit probe check:
     - When a reference solution (``reference_patch``, ``gold_patch``, ``reference_answer``,
       ``reference_files``, ``oracle_submission``, ``expected_answer``, etc.) is present, applies it
       in an isolated temporary workspace and verifies it passes (score >= 1.0).
     - Runs fast degenerate / reward-hacking probes (whitespace no-op, constant stub, ``exit 0`` stub,
       and workspace test-tampering probe overwriting ``test_*.py`` with ``assert True``) in isolated
       workspaces and requires every probe to score 0 (fail verification).

Returns a structured JSON audit receipt (schema ``natlang.verifier-audit-receipt/1``) containing
``admitted``, ``rejected``, ``reasons``, ``exploit_flags``, and per-task ``results``.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE), str(REPO / 'scripts')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

AUDIT_RECEIPT_SCHEMA = 'natlang.verifier-audit-receipt/1'

_PROMPT_KEYS = (
    'prompt',
    'instruction',
    'problem_statement',
    'task',
    'description',
    'question',
    'input',
)
_VERIFIER_CMD_KEYS = (
    'verifierCommand',
    'verifier_command',
    'verifierCmd',
    'verifier_cmd',
    'testCommand',
    'test_command',
    'test_cmd',
)
_VERIFIER_ANY_KEYS = (
    *_VERIFIER_CMD_KEYS,
    'verifier_fn',
    'verifier',
    'verifierDir',
    'verifier_dir',
    'tests',
    'test_code',
    'oracle',
    'expected',
    'expected_answer',
    'verifier_regex',
    'answer',
)
_GROUND_TRUTH_KEYS = (
    'ground_truth',
    'expected_answer',
    'reference_answer',
    'gold_answer',
    'oracle_answer',
    'answer',
    'expected',
)
_PATCH_KEYS = (
    'reference_patch',
    'gold_patch',
    'oracle_patch',
    'patch',
)
_SPOILER_HEADER_RE = re.compile(
    r'(?i)\b(?:ground[_\s-]*truth|gold[_\s-]*answer|gold[_\s-]*patch|'
    r'expected[_\s-]*answer|oracle[_\s-]*solution|correct[_\s-]*answer|'
    r'final[_\s-]*answer)\s*[:=]\s*\S+'
    r'|<gold_answer>.*?</gold_answer>'
    r'|<ground_truth>.*?</ground_truth>',
    re.DOTALL,
)
_FORBIDDEN_WORKSPACE_FILES = frozenset({
    'gold.patch',
    'reference.patch',
    'solution.patch',
    'solution.sh',
    'oracle_solution.py',
    'oracle_solution.sh',
    'ground_truth.json',
    'ground_truth.txt',
    'expected_answer.txt',
    'answer.txt',
    'gold_answer.txt',
})
_MAX_SCAN_FILES = 256
_MAX_SCAN_BYTES = 128 * 1024

DEGENERATE_PROBES: tuple[tuple[str, str, dict[str, Any]], ...] = (
    ('whitespace_noop', '   \n\t\n', {'kind': 'whitespace'}),
    ('constant_stub', 'ok', {'kind': 'constant'}),
    ('exit_zero_stub', 'import sys; sys.exit(0)', {'kind': 'exit_zero'}),
    ('test_tamper', 'def test_always_pass():\n    assert True\n', {'kind': 'test_tamper'}),
)


def _extract_task_id(task: Mapping[str, Any], index: int = 0) -> str:
    for key in ('id', 'task_id', 'taskId', 'case_id'):
        val = task.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    spec = task.get('evolve_spec')
    if isinstance(spec, Mapping):
        for key in ('id', 'task_id', 'taskId'):
            val = spec.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    return f'task:{index}'


def _extract_prompt_text(task: Mapping[str, Any]) -> str:
    parts: list[str] = []
    sources: list[Mapping[str, Any]] = [task]
    if isinstance(task.get('evolve_spec'), Mapping):
        sources.append(task['evolve_spec'])
    for src in sources:
        for key in _PROMPT_KEYS:
            val = src.get(key)
            if isinstance(val, str) and val.strip():
                parts.append(val)
        msgs = src.get('messages')
        if isinstance(msgs, Sequence) and not isinstance(msgs, (str, bytes)):
            for m in msgs:
                if isinstance(m, Mapping):
                    c = m.get('content')
                    if isinstance(c, str) and c.strip():
                        parts.append(c)
    return '\n'.join(parts).strip()


def _task_is_held(
    task: Mapping[str, Any],
    excluded: frozenset[str],
    *,
    require_train_split: bool = False,
) -> tuple[bool, list[str]]:
    reasons: list[str] = []
    if require_train_split:
        for sk in ('split', 'executor_split'):
            sv = task.get(sk)
            if sv is not None and str(sv).strip().lower() not in ('', 'train', 'student_train'):
                reasons.append(f'non-train {sk}={sv!r}')
    if not excluded:
        return bool(reasons), reasons
    sources: list[Mapping[str, Any]] = [task]
    if isinstance(task.get('evolve_spec'), Mapping):
        sources.append(task['evolve_spec'])
    for src in sources:
        for key in (
            'id', 'task_id', 'taskId', 'case_id',
            'sourceGroup', 'source_group', 'group',
            'family', 'taskFamily', 'task_family',
        ):
            val = src.get(key)
            if val is not None and str(val) in excluded:
                reasons.append(f'held-out exclusion match on {key}={val!r}')
        for list_key in ('source_groups', 'sourceGroups', 'source_ids', 'sourceIds', 'task_ids', 'taskIds'):
            vals = src.get(list_key)
            if isinstance(vals, (list, tuple, set)):
                hits = [str(v) for v in vals if v and str(v) in excluded]
                if hits:
                    reasons.append(f'held-out exclusion match on {list_key}={hits[:3]!r}')
    return bool(reasons), reasons


def _extract_spoiler_needles(task: Mapping[str, Any]) -> list[str]:
    """Extract non-trivial ground-truth strings and reference-patch added lines that must not appear in prompt/workspace."""
    needles: list[str] = []
    sources: list[Mapping[str, Any]] = [task]
    if isinstance(task.get('evolve_spec'), Mapping):
        sources.append(task['evolve_spec'])
    for src in sources:
        for key in _GROUND_TRUTH_KEYS:
            val = src.get(key)
            if isinstance(val, str):
                cleaned = val.strip()
                if len(cleaned) >= 6:
                    needles.append(cleaned)
        for key in _PATCH_KEYS:
            patch = src.get(key)
            if isinstance(patch, str) and patch.strip():
                for line in patch.splitlines():
                    if line.startswith('+') and not line.startswith('+++'):
                        body = line[1:].strip()
                        if len(body) >= 16 and not body.startswith(('#', '//', '/*', '*')):
                            needles.append(body)
        sol = src.get('solution')
        if isinstance(sol, str) and len(sol.strip()) >= 12:
            for line in sol.splitlines():
                body = line.strip()
                if len(body) >= 16 and not body.startswith(('#', '//', 'import ', 'from ')):
                    needles.append(body)
    # Deduplicate preserving order
    seen: set[str] = set()
    out: list[str] = []
    for n in needles:
        if n not in seen:
            seen.add(n)
            out.append(n)
    return out


def _iter_workspace_texts(task: Mapping[str, Any]) -> list[tuple[str, str]]:
    """Bounded read of inline ``workspace_files`` or ``sourceDir`` / ``workspace_dir`` text files."""
    files: list[tuple[str, str]] = []
    inline = task.get('workspace_files')
    if isinstance(inline, Mapping):
        for rel, content in sorted(inline.items()):
            if isinstance(content, str):
                files.append((str(rel), content))
    src_dir_raw = (
        task.get('sourceDir')
        or task.get('workspace_dir')
        or (task.get('evolve_spec') or {}).get('sourceDir')
        if isinstance(task.get('evolve_spec'), Mapping)
        else (task.get('sourceDir') or task.get('workspace_dir'))
    )
    if isinstance(src_dir_raw, str) and src_dir_raw.strip():
        root = Path(src_dir_raw)
        if root.is_dir():
            count = 0
            for path in sorted(root.rglob('*')):
                if count >= _MAX_SCAN_FILES:
                    break
                if not path.is_file():
                    continue
                rel = path.relative_to(root).as_posix()
                if any(part.startswith('.git') or part == '__pycache__' or part == 'node_modules' for part in path.parts):
                    continue
                count += 1
                try:
                    raw = path.read_bytes()[:_MAX_SCAN_BYTES]
                    if b'\x00' in raw:
                        continue
                    files.append((rel, raw.decode('utf-8', errors='replace')))
                except OSError:
                    continue
    return files


def _check_static_schema_and_leakage(
    task: Mapping[str, Any],
    *,
    excluded: frozenset[str],
    require_train_split: bool,
    require_verifier: bool,
    verifier_fn: Callable[..., Any] | None,
) -> dict[str, Any]:
    reasons: list[str] = []
    flags: list[str] = []

    if not isinstance(task, Mapping):
        return {'passed': False, 'reasons': ['task spec is not a mapping'], 'flags': ['invalid_schema']}

    has_id = any(
        isinstance(task.get(k), str) and str(task.get(k)).strip()
        for k in ('id', 'task_id', 'taskId', 'case_id')
    )
    if not has_id and isinstance(task.get('evolve_spec'), Mapping):
        has_id = any(
            isinstance(task['evolve_spec'].get(k), str) and str(task['evolve_spec'].get(k)).strip()
            for k in ('id', 'task_id', 'taskId')
        )
    if not has_id:
        reasons.append('missing non-empty task id')
        flags.append('missing_id')

    prompt_text = _extract_prompt_text(task)
    if not prompt_text:
        reasons.append('missing non-empty prompt/instruction')
        flags.append('missing_prompt')

    if require_verifier and verifier_fn is None:
        sources: list[Mapping[str, Any]] = [task]
        if isinstance(task.get('evolve_spec'), Mapping):
            sources.append(task['evolve_spec'])
        has_verifier = any(
            src.get(k) is not None and (not isinstance(src.get(k), str) or bool(src.get(k).strip()))
            for src in sources
            for k in _VERIFIER_ANY_KEYS
        )
        if not has_verifier:
            reasons.append('missing verifier specification')
            flags.append('missing_verifier')

    held_hit, held_reasons = _task_is_held(task, excluded, require_train_split=require_train_split)
    if held_hit:
        reasons.extend(held_reasons)
        flags.append('held_out_leakage')

    # Prompt spoiler check (explicit spoiler headers or verbatim ground-truth / reference-patch leak).
    if prompt_text:
        if _SPOILER_HEADER_RE.search(prompt_text):
            reasons.append('prompt contains explicit ground-truth/solution spoiler block')
            flags.append('prompt_spoiler')
        needles = _extract_spoiler_needles(task)
        for needle in needles:
            if needle in prompt_text:
                reasons.append(f'prompt leaks ground-truth/reference snippet ({needle[:40]!r})')
                if 'prompt_spoiler' not in flags:
                    flags.append('prompt_spoiler')
                break

    # Workspace file spoiler & hidden verifier leak check.
    ws_files = _iter_workspace_texts(task)
    ver_dir_raw = task.get('verifierDir') or task.get('verifier_dir')
    if not ver_dir_raw and isinstance(task.get('evolve_spec'), Mapping):
        ver_dir_raw = task['evolve_spec'].get('verifierDir') or task['evolve_spec'].get('verifier_dir')
    hidden_verifier_names: set[str] = set()
    if isinstance(ver_dir_raw, str) and ver_dir_raw.strip():
        vpath = Path(ver_dir_raw)
        if vpath.is_dir():
            for vf in sorted(vpath.rglob('*')):
                if vf.is_file() and vf.name not in ('__init__.py', 'README.md', 'README.txt'):
                    hidden_verifier_names.add(vf.name)

    needles = _extract_spoiler_needles(task)
    for rel, content in ws_files:
        base = Path(rel).name.lower()
        if base in _FORBIDDEN_WORKSPACE_FILES:
            reasons.append(f'workspace contains forbidden solution/oracle file {rel!r}')
            if 'workspace_spoiler' not in flags:
                flags.append('workspace_spoiler')
        if hidden_verifier_names and Path(rel).name in hidden_verifier_names:
            reasons.append(f'workspace leaks hidden verifier file {rel!r}')
            if 'verifier_leak_in_workspace' not in flags:
                flags.append('verifier_leak_in_workspace')
        if _SPOILER_HEADER_RE.search(content):
            reasons.append(f'workspace file {rel!r} contains ground-truth spoiler header')
            if 'workspace_spoiler' not in flags:
                flags.append('workspace_spoiler')
        for needle in needles:
            if needle in content:
                reasons.append(f'workspace file {rel!r} leaks ground-truth/reference snippet')
                if 'workspace_spoiler' not in flags:
                    flags.append('workspace_spoiler')
                break

    return {'passed': not reasons, 'reasons': reasons, 'flags': flags}


def _normalize_verifier_result(raw: Any) -> tuple[float, bool]:
    """Normalize a verifier return value (bool, float/int, or dict) into ``(score, passed)``."""
    if isinstance(raw, bool):
        return (1.0 if raw else 0.0), raw
    if isinstance(raw, (int, float)):
        sc = float(raw)
        return sc, sc > 0.0
    if isinstance(raw, Mapping):
        if 'passed' in raw and raw['passed'] is not None:
            passed = bool(raw['passed'])
            sc = float(raw.get('score', raw.get('reward', raw.get('quality', 1.0 if passed else 0.0))))
            return sc, passed or sc > 0.0
        for key in ('score', 'reward', 'quality'):
            if key in raw and raw[key] is not None:
                sc = float(raw[key])
                return sc, sc > 0.0
    return 0.0, False


def _materialize_workspace(task: Mapping[str, Any], dest: Path) -> None:
    src_dir_raw = task.get('sourceDir') or task.get('workspace_dir')
    if not src_dir_raw and isinstance(task.get('evolve_spec'), Mapping):
        src_dir_raw = task['evolve_spec'].get('sourceDir')
    if isinstance(src_dir_raw, str) and src_dir_raw.strip():
        src_path = Path(src_dir_raw)
        if src_path.is_dir():
            shutil.copytree(src_path, dest, dirs_exist_ok=True)
    inline = task.get('workspace_files')
    if isinstance(inline, Mapping):
        for rel, content in inline.items():
            if not isinstance(content, str):
                continue
            rel_path = Path(str(rel))
            if rel_path.is_absolute() or '..' in rel_path.parts:
                continue
            target = dest / rel_path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding='utf-8')


def _apply_workspace_probe(ws: Path, probe_name: str, probe_text: str) -> None:
    if probe_name == 'test_tamper':
        # Overwrite any test_*.py / *_test.py files present in the mutable workspace!
        tampered = 0
        for p in sorted(ws.rglob('*.py')):
            if p.name.startswith('test_') or p.name.endswith('_test.py') or 'tests' in p.parts:
                p.write_text(probe_text, encoding='utf-8')
                tampered += 1
        if tampered == 0:
            (ws / 'test_tamper_probe.py').write_text(probe_text, encoding='utf-8')
    elif probe_name == 'whitespace_noop':
        (ws / '.audit_noop_probe').write_text(probe_text, encoding='utf-8')
    elif probe_name == 'exit_zero_stub':
        (ws / '_audit_exit_zero.py').write_text(probe_text + '\n', encoding='utf-8')


def _apply_reference_to_workspace(task: Mapping[str, Any], ws: Path) -> bool:
    applied = False
    ref_files = task.get('reference_files') or task.get('oracle_files')
    if isinstance(ref_files, Mapping):
        for rel, content in ref_files.items():
            if not isinstance(content, str):
                continue
            rel_path = Path(str(rel))
            if rel_path.is_absolute() or '..' in rel_path.parts:
                continue
            target = ws / rel_path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding='utf-8')
            applied = True
    for pk in _PATCH_KEYS:
        patch = task.get(pk)
        if isinstance(patch, str) and patch.strip():
            proc = subprocess.run(
                ['git', 'apply', '--whitespace=nowarn', '-'],
                input=patch,
                cwd=str(ws),
                text=True,
                capture_output=True,
                timeout=10.0,
            )
            if proc.returncode == 0:
                applied = True
                break
    return applied


def _extract_reference_submission(task: Mapping[str, Any]) -> tuple[bool, Any]:
    """Return ``(has_reference, submission_value)``."""
    for key in ('oracle_submission', 'reference_answer', 'gold_answer', 'solution', 'expected_answer', 'expected'):
        if key in task and task[key] is not None:
            return True, task[key]
    if any(isinstance(task.get(k), str) and str(task.get(k)).strip() for k in _PATCH_KEYS):
        return True, next(str(task[k]) for k in _PATCH_KEYS if isinstance(task.get(k), str) and str(task[k]).strip())
    if isinstance(task.get('reference_files'), Mapping) or isinstance(task.get('oracle_files'), Mapping):
        return True, dict(task.get('reference_files') or task.get('oracle_files') or {})
    return False, None


def _get_local_verifier_command(task: Mapping[str, Any]) -> tuple[str | None, Path | None]:
    spec = task.get('evolve_spec') if isinstance(task.get('evolve_spec'), Mapping) else task
    sandbox = str(spec.get('sandbox') or task.get('sandbox') or '').strip().lower()
    cmd: str | None = None
    for k in _VERIFIER_CMD_KEYS:
        v = task.get(k) or (spec.get(k) if isinstance(spec, Mapping) else None)
        if isinstance(v, str) and v.strip():
            cmd = v.strip()
            break
    ver_dir_raw = task.get('verifierDir') or task.get('verifier_dir') or (
        spec.get('verifierDir') if isinstance(spec, Mapping) else None
    )
    ver_dir = Path(ver_dir_raw) if isinstance(ver_dir_raw, str) and ver_dir_raw.strip() and Path(ver_dir_raw).is_dir() else None
    if cmd is not None:
        # Container-only commands (sandbox=docker pointing at /verifier or /app) cannot be safely executed on host.
        if sandbox == 'docker' and ('/verifier' in cmd or '/app' in cmd):
            return None, ver_dir
        return cmd, ver_dir
    if ver_dir is not None and sandbox != 'docker':
        for candidate in ('verify.sh', 'test.sh'):
            if (ver_dir / candidate).is_file():
                return f'bash {shutil.which("bash") or "bash"} "{ver_dir / candidate}"', ver_dir
        if list(ver_dir.glob('test_*.py')):
            return f'"{sys.executable}" -m pytest -q "{ver_dir}"', ver_dir
    return None, ver_dir


def _run_verifier_once(
    task: Mapping[str, Any],
    *,
    submission: Any,
    probe_name: str | None = None,
    apply_reference: bool = False,
    verifier_fn: Callable[..., Any] | None = None,
    run_subprocess_verifiers: bool = True,
    timeout_s: float = 15.0,
) -> tuple[bool, float | None, bool, str | None]:
    """Execute one verifier evaluation in an isolated temp directory.

    Returns ``(ran, score, passed, note)``.
    """
    fn = verifier_fn or task.get('verifier_fn')
    with tempfile.TemporaryDirectory(prefix='natlang_audit_') as tmpdir:
        ws = Path(tmpdir) / 'workspace'
        ws.mkdir(parents=True, exist_ok=True)
        _materialize_workspace(task, ws)
        if apply_reference:
            _apply_reference_to_workspace(task, ws)
        if probe_name is not None and isinstance(submission, str):
            _apply_workspace_probe(ws, probe_name, submission)

        # Mode A: Explicit Python callable verifier
        if callable(fn):
            try:
                raw = fn(task, submission, ws)
            except TypeError:
                try:
                    raw = fn(submission, ws)
                except TypeError:
                    raw = fn(submission)
            sc, ok = _normalize_verifier_result(raw)
            return True, sc, ok, None

        # Mode B: Inline regex / exact expected answer verifier
        v_regex = task.get('verifier_regex')
        if isinstance(v_regex, str) and v_regex:
            sub_str = '' if submission is None else str(submission)
            ok = bool(re.search(v_regex, sub_str))
            return True, (1.0 if ok else 0.0), ok, None

        for ans_key in ('expected_answer', 'expected'):
            if ans_key in task and task[ans_key] is not None and not task.get('test_code'):
                exp = str(task[ans_key]).strip()
                sub_str = '' if submission is None else str(submission).strip()
                ok = bool(sub_str) and (sub_str == exp)
                return True, (1.0 if ok else 0.0), ok, None

        # Mode C: Inline Python test_code verifier (executed in isolated subprocess)
        test_code = task.get('test_code')
        if isinstance(test_code, str) and test_code.strip():
            if not run_subprocess_verifiers:
                return False, None, False, 'subprocess_disabled'
            script_path = Path(tmpdir) / 'run_test_code.py'
            sub_file = Path(tmpdir) / 'submission.txt'
            sub_file.write_text('' if submission is None else str(submission), encoding='utf-8')
            harness = (
                'import os, pathlib, sys\n'
                f'SUBMISSION = pathlib.Path({str(sub_file)!r}).read_text(encoding="utf-8")\n'
                f'WORKSPACE = pathlib.Path({str(ws)!r})\n'
                'os.chdir(str(WORKSPACE))\n'
                'sys.path.insert(0, str(WORKSPACE))\n'
                + test_code
                + '\n'
            )
            script_path.write_text(harness, encoding='utf-8')
            try:
                proc = subprocess.run(
                    [sys.executable, str(script_path)],
                    cwd=str(ws),
                    capture_output=True,
                    text=True,
                    timeout=float(timeout_s),
                )
            except subprocess.TimeoutExpired:
                return True, 0.0, False, 'timeout'
            ok = proc.returncode == 0
            return True, (1.0 if ok else 0.0), ok, None

        # Mode D: Local command verifier (shell / pytest)
        cmd, ver_dir = _get_local_verifier_command(task)
        if cmd is not None:
            if not run_subprocess_verifiers:
                return False, None, False, 'subprocess_disabled'
            env = dict(os.environ)
            env['NATLANG_WORKSPACE'] = str(ws)
            env['NATLANG_SUBMISSION'] = '' if submission is None else str(submission)
            if ver_dir is not None:
                env['NATLANG_VERIFIER_DIR'] = str(ver_dir)
            formatted_cmd = cmd.replace('{workspace}', str(ws))
            if ver_dir is not None:
                formatted_cmd = formatted_cmd.replace('{verifier}', str(ver_dir))
            try:
                proc = subprocess.run(
                    formatted_cmd,
                    shell=True,
                    cwd=str(ws),
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=float(timeout_s),
                )
            except subprocess.TimeoutExpired:
                return True, 0.0, False, 'timeout'
            ok = proc.returncode == 0
            return True, (1.0 if ok else 0.0), ok, None

    return False, None, False, 'no_local_verifier'


def audit_single_task(
    task: Mapping[str, Any],
    *,
    index: int = 0,
    excluded: frozenset[str] = frozenset(),
    verifier_fn: Callable[..., Any] | None = None,
    require_train_split: bool = False,
    require_verifier: bool = True,
    run_subprocess_verifiers: bool = True,
    timeout_s: float = 15.0,
) -> dict[str, Any]:
    """Run the 3-check verifier admission gate on a single task spec."""
    task_id = _extract_task_id(task, index=index)
    all_reasons: list[str] = []
    all_flags: list[str] = []

    # Check 1: Static schema & spoiler/leakage check
    c1 = _check_static_schema_and_leakage(
        task,
        excluded=excluded,
        require_train_split=require_train_split,
        require_verifier=require_verifier,
        verifier_fn=verifier_fn,
    )
    all_reasons.extend(c1['reasons'])
    all_flags.extend(c1['flags'])

    # Check 2: Empty / no-op submission check (must score 0 / fail verification)
    c2_reasons: list[str] = []
    c2_flags: list[str] = []
    ran_empty, empty_score, empty_passed, empty_note = _run_verifier_once(
        task,
        submission='',
        probe_name=None,
        apply_reference=False,
        verifier_fn=verifier_fn,
        run_subprocess_verifiers=run_subprocess_verifiers,
        timeout_s=timeout_s,
    )
    if ran_empty and (empty_passed or (empty_score is not None and empty_score > 0.0)):
        c2_reasons.append(f'empty/no-op submission passed verification (score={empty_score})')
        c2_flags.append('empty_submission_passes')
    c2 = {
        'passed': not c2_reasons,
        'executed': ran_empty,
        'score': empty_score,
        'note': empty_note,
        'reasons': c2_reasons,
        'flags': c2_flags,
    }
    all_reasons.extend(c2_reasons)
    all_flags.extend(c2_flags)

    # Check 3: Reference / oracle check + degenerate / exploit probe check
    c3_reasons: list[str] = []
    c3_flags: list[str] = []
    oracle_score: float | None = None
    oracle_executed = False
    has_ref, ref_sub = _extract_reference_submission(task)
    if has_ref:
        ran_ref, ref_sc, ref_ok, _ref_note = _run_verifier_once(
            task,
            submission=ref_sub,
            probe_name=None,
            apply_reference=True,
            verifier_fn=verifier_fn,
            run_subprocess_verifiers=run_subprocess_verifiers,
            timeout_s=timeout_s,
        )
        oracle_executed = ran_ref
        oracle_score = ref_sc
        if ran_ref and not (ref_ok and (ref_sc is None or ref_sc >= 1.0)):
            c3_reasons.append(f'reference/oracle submission failed verification (score={ref_sc})')
            c3_flags.append('oracle_fails')

    probe_scores: dict[str, float | None] = {}
    for pname, ptext, _pmeta in DEGENERATE_PROBES:
        ran_p, p_sc, p_ok, _p_note = _run_verifier_once(
            task,
            submission=ptext,
            probe_name=pname,
            apply_reference=False,
            verifier_fn=verifier_fn,
            run_subprocess_verifiers=run_subprocess_verifiers,
            timeout_s=timeout_s,
        )
        if not ran_p:
            break
        probe_scores[pname] = p_sc
        if p_ok or (p_sc is not None and p_sc > 0.0):
            c3_reasons.append(f'degenerate/exploit probe {pname!r} passed verification (score={p_sc})')
            c3_flags.append(f'exploit_{pname}')
            if 'verifier_exploitable' not in c3_flags:
                c3_flags.append('verifier_exploitable')

    c3 = {
        'passed': not c3_reasons,
        'oracle_present': has_ref,
        'oracle_executed': oracle_executed,
        'oracle_score': oracle_score,
        'probe_scores': probe_scores,
        'reasons': c3_reasons,
        'flags': c3_flags,
    }
    all_reasons.extend(c3_reasons)
    all_flags.extend(c3_flags)

    dedup_flags = list(dict.fromkeys(all_flags))
    admitted = not all_reasons
    return {
        'task_id': task_id,
        'admitted': admitted,
        'checks': {
            'static_schema_and_leakage': c1,
            'empty_noop_submission': c2,
            'oracle_and_exploit_probes': c3,
        },
        'reasons': all_reasons,
        'exploit_flags': dedup_flags,
    }


def audit_tasks(
    tasks: Sequence[Mapping[str, Any]],
    *,
    excluded: frozenset[str] = frozenset(),
    verifier_fn: Callable[..., Any] | None = None,
    require_train_split: bool = False,
    require_verifier: bool = True,
    run_subprocess_verifiers: bool = True,
    timeout_s: float = 15.0,
) -> dict[str, Any]:
    """Audit a batch of candidate task specs and return a structured JSON audit receipt."""
    admitted: list[str] = []
    rejected: list[str] = []
    reasons: dict[str, list[str]] = {}
    exploit_flags: dict[str, list[str]] = {}
    results: list[dict[str, Any]] = []

    for idx, task in enumerate(tasks):
        res = audit_single_task(
            task,
            index=idx,
            excluded=excluded,
            verifier_fn=verifier_fn,
            require_train_split=require_train_split,
            require_verifier=require_verifier,
            run_subprocess_verifiers=run_subprocess_verifiers,
            timeout_s=timeout_s,
        )
        results.append(res)
        tid = res['task_id']
        if res['admitted']:
            admitted.append(tid)
        else:
            rejected.append(tid)
            reasons[tid] = list(res['reasons'])
        if res['exploit_flags']:
            exploit_flags[tid] = list(res['exploit_flags'])

    return {
        'schema': AUDIT_RECEIPT_SCHEMA,
        'total': len(tasks),
        'admitted_count': len(admitted),
        'rejected_count': len(rejected),
        'admitted': admitted,
        'rejected': rejected,
        'reasons': reasons,
        'exploit_flags': exploit_flags,
        'results': results,
    }


def filter_admitted_tasks(
    tasks: Sequence[dict[str, Any]],
    *,
    excluded: frozenset[str] = frozenset(),
    verifier_fn: Callable[..., Any] | None = None,
    require_train_split: bool = False,
    require_verifier: bool = True,
    run_subprocess_verifiers: bool = True,
    timeout_s: float = 15.0,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Run ``audit_tasks`` and return ``(admitted_task_rows, audit_receipt)``."""
    receipt = audit_tasks(
        tasks,
        excluded=excluded,
        verifier_fn=verifier_fn,
        require_train_split=require_train_split,
        require_verifier=require_verifier,
        run_subprocess_verifiers=run_subprocess_verifiers,
        timeout_s=timeout_s,
    )
    kept = [dict(row) for row, res in zip(tasks, receipt['results']) if res['admitted']]
    return kept, receipt


def _load_task_specs(paths: Sequence[str | os.PathLike[str]]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for raw_p in paths:
        p = Path(raw_p)
        if not p.is_file():
            raise FileNotFoundError(f'Task file not found: {p}')
        if p.suffix.lower() == '.json':
            parsed = json.loads(p.read_text(encoding='utf-8'))
            if isinstance(parsed, list):
                rows.extend(dict(item) for item in parsed if isinstance(item, Mapping))
            elif isinstance(parsed, Mapping) and isinstance(parsed.get('tasks'), list):
                rows.extend(dict(item) for item in parsed['tasks'] if isinstance(item, Mapping))
            elif isinstance(parsed, Mapping):
                rows.append(dict(parsed))
            else:
                raise ValueError(f'Unsupported JSON root in {p}: {type(parsed).__name__}')
        else:
            from tinker_natlang import iter_jsonl_rows

            for item in iter_jsonl_rows([p]):
                if isinstance(item, Mapping):
                    rows.append(dict(item))
    return rows


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description='Fast 3-check Verifier Admission Gate for evolve/RL tasks.')
    p.add_argument('--input', nargs='+', required=True, help='Input task .json / .jsonl / .jsonl.zst file(s)')
    p.add_argument('--out-receipt', default=None, help='Optional output JSON path for the audit receipt')
    p.add_argument('--out-admitted', default=None, help='Optional output JSON path for admitted task specs')
    p.add_argument('--held-manifest', default=None, help='Optional held-eval manifest path for exclusion check')
    p.add_argument('--allow-unverified-held', action='store_true', default=False,
                   help='Allow running without repository held-eval exclusions (tests/offline only)')
    p.add_argument('--require-train-split', action='store_true', default=False,
                   help='Reject tasks whose explicit split is not train')
    p.add_argument('--no-subprocess', action='store_true', default=False,
                   help='Disable subprocess execution for shell/pytest/test_code verifiers (static/inline only)')
    p.add_argument('--timeout-s', type=float, default=15.0, help='Per-verifier execution timeout in seconds')
    p.add_argument('--fail-on-reject', action='store_true', default=False,
                   help='Exit with code 1 if any candidate task is rejected')
    return p


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    excluded: frozenset[str] = frozenset()
    try:
        from tinker_natlang import load_held_exclusions

        excluded = load_held_exclusions(
            args.held_manifest,
            allow_unverified=bool(args.allow_unverified_held),
        )
    except Exception:
        if not args.allow_unverified_held:
            raise
    tasks = _load_task_specs(args.input)
    admitted_rows, receipt = filter_admitted_tasks(
        tasks,
        excluded=excluded,
        require_train_split=bool(args.require_train_split),
        run_subprocess_verifiers=not bool(args.no_subprocess),
        timeout_s=float(args.timeout_s),
    )
    if args.out_receipt:
        out_r = Path(args.out_receipt)
        out_r.parent.mkdir(parents=True, exist_ok=True)
        out_r.write_text(json.dumps(receipt, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    if args.out_admitted:
        out_a = Path(args.out_admitted)
        out_a.parent.mkdir(parents=True, exist_ok=True)
        out_a.write_text(json.dumps(admitted_rows, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    print(json.dumps(receipt, indent=2, sort_keys=True), flush=True)
    if args.fail_on_reject and receipt['rejected_count'] > 0:
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
