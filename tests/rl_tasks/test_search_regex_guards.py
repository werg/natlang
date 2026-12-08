"""Unit tests for regex/flags guards in RL repo/git service templates (`codebase`, `git_history`, `real_repo_tracing`)."""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.rl_tasks.sources import codebase, git_history, real_repo_tracing  # noqa: E402


def _run_node_ts(ts_source: str, tmp_path: Path, name: str) -> dict:
    node = shutil.which('node')
    if not node:
        pytest.skip('node binary not available')
    script = tmp_path / f'{name}.mts'
    script.write_text(ts_source, encoding='utf-8')
    proc = subprocess.run([node, str(script)], capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f'node failed:\nstdout:\n{proc.stdout}\nstderr:\n{proc.stderr}'
    return json.loads(proc.stdout.strip())


def test_real_repo_tracing_search_guards_object_flags_and_invalid_regex(tmp_path: Path):
    files = {'a.py': 'def foo(bar):\n    return FOO + 1\n'}
    svc = (
        real_repo_tracing.REPO_SERVICE_TEMPLATE
        .replace('__REPO_NAME__', json.dumps('demo'))
        .replace('__FILES__', json.dumps(files))
    )
    harness = svc + r'''
const r1 = search('foo', {} as any);
const r2 = search('foo', { flags: 'i' } as any);
const r3 = search('foo', 'gi');
let errMsg = '';
try {
  search('foo(bar');
} catch (e: any) {
  errMsg = `${e?.name}: ${e?.message}`;
}
console.log(JSON.stringify({ r1, r2, r3, errMsg }));
'''
    out = _run_node_ts(harness, tmp_path, 'real_repo_tracing_svc')
    assert len(out['r1']) == 1 and out['r1'][0]['line'] == 1
    assert len(out['r2']) == 2
    assert len(out['r3']) == 2
    assert out['errMsg'].startswith('SyntaxError: Invalid regular expression')
    assert 'Escape literal regex metacharacters' in out['errMsg']
    assert '\\\\' in out['errMsg']


def test_codebase_search_guards_object_flags_and_invalid_regex(tmp_path: Path):
    asset_data = json.dumps({'pkg/mod.py': 'alpha(1)\nALPHA(2)\n'}).encode('utf-8')
    asset = tmp_path / 'repo.json'
    asset.write_bytes(asset_data)
    sha = hashlib.sha256(asset_data).hexdigest()
    svc = (
        codebase.SERVICE
        .replace('__ROOT__', json.dumps(str(tmp_path)))
        .replace('__FILE__', json.dumps('repo.json'))
        .replace('__SHA__', json.dumps(sha))
        .replace('__PATCH__', '{}')
    )
    harness = svc + r'''
const r1 = search('alpha', {} as any);
const r2 = search('alpha', { flags: 'i' } as any);
let errMsg = '';
try {
  search('alpha[1');
} catch (e: any) {
  errMsg = `${e?.name}: ${e?.message}`;
}
console.log(JSON.stringify({ r1, r2, errMsg }));
'''
    out = _run_node_ts(harness, tmp_path, 'codebase_svc')
    assert len(out['r1']) == 1
    assert len(out['r2']) == 2
    assert out['errMsg'].startswith('SyntaxError: Invalid regular expression')
    assert 'Escape literal regex metacharacters' in out['errMsg']


def test_git_history_grep_and_log_guard_object_flags_and_invalid_regex(tmp_path: Path):
    snap = {
        'repo': 'demo',
        'branch': 'main',
        'tip': {'a.py': 'b1'},
        'commits': [{
            'sha': 'a' * 40,
            'author': 'Dev',
            'email': 'dev@example.com',
            'date': '2026-01-01T00:00:00Z',
            'parents': [],
            'subject': 'Add foo(bar)',
            'message': 'Add foo(bar)\n',
            'changes': [{'path': 'a.py', 'status': 'A', 'added': 2, 'deleted': 0, 'old': None}],
        }],
        'patches': {'a' * 40: ''},
        'blobs': {'b1': 'def foo(bar):\n    return FOO\n'},
    }
    raw = json.dumps(snap).encode('utf-8')
    (tmp_path / 'git.json').write_bytes(raw)
    sha = hashlib.sha256(raw).hexdigest()
    svc = (
        git_history.SERVICE
        .replace('__ROOT__', json.dumps(str(tmp_path)))
        .replace('__FILE__', json.dumps('git.json'))
        .replace('__SHA__', json.dumps(sha))
    )
    harness = svc + r'''
const g1 = grep('foo', 'HEAD', {} as any);
const g2 = grep('foo', 'HEAD', { flags: 'i' } as any);
const l1 = log({ grep: 'FOO', flags: { flags: 'i' } as any });
let grepErr = '';
try {
  grep('foo(bar', 'HEAD');
} catch (e: any) {
  grepErr = `${e?.name}: ${e?.message}`;
}
let logErr = '';
try {
  log({ grep: 'foo(bar' });
} catch (e: any) {
  logErr = `${e?.name}: ${e?.message}`;
}
console.log(JSON.stringify({ g1, g2, l1Count: l1.length, grepErr, logErr }));
'''
    out = _run_node_ts(harness, tmp_path, 'git_history_svc')
    assert len(out['g1']) == 1
    assert len(out['g2']) == 2
    assert out['l1Count'] == 1
    assert out['grepErr'].startswith('SyntaxError: Invalid regular expression')
    assert 'Escape literal regex metacharacters' in out['grepErr']
    assert out['logErr'].startswith('SyntaxError: Invalid regular expression')
    assert 'Escape literal regex metacharacters' in out['logErr']
