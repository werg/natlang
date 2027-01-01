#!/usr/bin/env python3
"""Standing full check of origin/main on the DGX for both machines (coordinator 2026-10-12).

Pop's GPU and memory cannot run the full main check (Python suite, ts-host build, the full TS test files, native
conformance: everything `scripts/check-main.sh` runs). A user timer (`natlang-full-check-main.timer`, every 30 min)
runs `full_check_service.py tick`:

1. A run in progress whose ledger unit has ended is finished: its summary and failures are read from the log, a coord
   note goes to Pop with the commit, the commands, the log path and the failures; every open request to DGX that asks
   for a full check (matches FULL_CHECK) and names commits contained in the checked commit is answered; each failing
   step or test is routed with the last commit that touched its test file (sent to all). The worktree is removed.
2. When no run is in progress and origin/main moved since the last run, a clean worktree at origin/main is checked out
   and `scripts/check-main.sh` runs there as ledger unit natlang-full-check-<sha> (low priority, resumable: a
   preempted run restarts from scratch on relaunch).

State: ~/.local/state/natlang/full-check.json; logs: ~/data/full-check/<sha>.log (kept).
  full_check_service.py tick        (what the timer runs)
  full_check_service.py status
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
STATE = Path.home() / '.local/state/natlang/full-check.json'
BASE = Path.home() / 'data/full-check'
AS = 'dgx-full-check'
FULL_CHECK = re.compile(r'full (main )?check|check-main|full grader|grader check', re.I)
COMMIT = re.compile(r'\b[0-9a-f]{7,40}\b')


def git(*args: str, cwd: Path = REPO, check: bool = True) -> str:
    return subprocess.run(['git', *args], cwd=cwd, check=check, capture_output=True, text=True).stdout.strip()


def load() -> dict:
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save(state: dict) -> None:
    STATE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE.with_suffix('.tmp')
    tmp.write_text(json.dumps(state, indent=1, sort_keys=True) + '\n')
    tmp.replace(STATE)


def unit_live(unit: str) -> bool:
    for name in (f'{unit}.service', f'{unit}-launch.service'):
        if subprocess.run(['systemctl', '--user', 'is-active', '-q', name]).returncode == 0:
            return True
    try:
        status = json.loads(subprocess.run(['python3', str(REPO / 'scripts/memory_ledger.py'), 'status'],
                                           capture_output=True, text=True).stdout)
        return any(w['unit'] == f'{unit}.service' for w in status.get('waiting', []))
    except (ValueError, KeyError, TypeError):
        return True  # unknown: do not declare it finished


def coord(*args: str) -> str:
    return subprocess.run(['python3', str(REPO / 'scripts/coord.py'), '--as', AS, *args], cwd=REPO,
                          capture_output=True, text=True).stdout


def launch(state: dict, sha: str) -> None:
    BASE.mkdir(parents=True, exist_ok=True)
    wt = BASE / f'wt-{sha[:10]}'
    if wt.exists():
        git('worktree', 'remove', '--force', str(wt), check=False)
    git('worktree', 'add', '-q', '--detach', str(wt), sha)
    log = BASE / f'{sha[:10]}.log'
    unit = f'natlang-full-check-{sha[:10]}'
    temporary = Path(os.environ.get('NATLANG_FULL_CHECK_TMPDIR', str(BASE / 'tmp'))) / sha[:10]
    temporary.mkdir(parents=True, exist_ok=True)
    marker = temporary / '.full-check-owner'
    if temporary.is_symlink() or (marker.exists() and marker.read_text() != sha):
        raise ValueError('full-check temporary directory belongs to another owner')
    if not marker.exists() and any(temporary.iterdir()):
        raise ValueError('full-check temporary directory has unowned contents')
    marker.write_text(sha)
    # The Neuralese TS tests' Python reference server runs on the GPU: on the CPU, beside training, it held 10-16 GB and
    # neuralese-learning.test.mjs never finished in its 900 s (a timeout in every verdict); its orphaned server then sat
    # beside neuralese-server.test.mjs's own, which was the 18.3 GB peak and the OOM kill at 18 GB (9361c4f989). On the
    # GPU the file passes in ~80 s at ~10 GB (host plus CUDA), and test-files.mjs now kills a file's process group.
    command = f'NATLANG_NEURALESE_DEVICE=cuda scripts/check-main.sh > {log} 2>&1; echo exit=$? >> {log}'
    # 13 GB: measured with CUDA memory counted (2026-10-12): python-neuralese-gpu 12.2 GB (the real-Mellum-layers
    # precision ramp test alone allocates 8.6 GB of CUDA), neuralese-learning on the GPU 10.4 GB, python-neuralese 4.0,
    # everything else below 2 GB. A 2 GB admission reserve, since beside Mellum training at its 92-96 GB peak only
    # 12-16 GB is obtainable.
    # `run --wait` blocks until admitted. It runs as its own transient user unit (the launcher): a child of the timer's
    # oneshot tick would be in the tick's cgroup and killed when the tick exits (KillMode=control-group), leaving no run.
    ledger_log = BASE / f'{sha[:10]}.ledger.log'
    subprocess.run(['systemctl', '--user', 'reset-failed', f'{unit}-launch.service'], capture_output=True)
    subprocess.run(['systemd-run', '--user', '--collect', '--unit', f'{unit}-launch', '--property=Type=exec', f'--working-directory={REPO}',
                    '-p', f'StandardOutput=append:{ledger_log}', '-p', f'StandardError=append:{ledger_log}',
                    'python3', str(REPO / 'scripts/memory_ledger.py'), 'run', '--unit', unit, '--budget-gb', '13', '--reserve-gb', '2',
                    '--priority', 'low', '--resumable', '--wait', '86400', '--workdir', str(wt), '--',
                    'env', f'TMPDIR={temporary}', 'sh', '-c', command], check=True, capture_output=True)
    state['running'] = {'sha': sha, 'unit': unit, 'worktree': str(wt), 'log': str(log), 'started': time.time(),
                        'temporary_directory': str(temporary),
                        'command': f'python3 scripts/memory_ledger.py run --unit {unit} --budget-gb 13 --reserve-gb 2 --priority '
                                   f'low --resumable --workdir {wt} -- sh -c "{command}"'}
    save(state)


def clean_temporary(run: dict) -> None:
    if not run.get('temporary_directory'):
        return
    path = Path(run['temporary_directory'])
    if not path.exists() and not path.is_symlink():
        # tmpfs (/dev/shm) is cleared across reboots; an already-absent directory needs no removal.
        return
    marker = path / '.full-check-owner'
    if (path.name != run['sha'][:10] or path.is_symlink()
            or not marker.is_file() or marker.read_text() != run['sha']):
        raise ValueError('refusing to remove unowned full-check temporary directory')
    # Frozen runtime fixtures deliberately remove write permission. Restore it
    # only on this verified terminal run's own directories, never symlink targets.
    for current, directories, _ in os.walk(path, followlinks=False):
        for directory in [Path(current), *(Path(current)/name for name in directories)]:
            info = directory.lstat()
            if stat.S_ISLNK(info.st_mode):
                continue
            if info.st_uid != os.getuid():
                raise ValueError(f'refusing to change another owner\'s fixture: {directory}')
            if info.st_mode & 0o700 != 0o700:
                directory.chmod(stat.S_IMODE(info.st_mode) | 0o700)
    # Keep the ownership witness until every child is gone, so a failed cleanup
    # remains safely retryable instead of stranding an unmarked partial tree.
    for child in path.iterdir():
        if child == marker:
            continue
        if child.is_dir() and not child.is_symlink():
            shutil.rmtree(child)
        else:
            child.unlink()
    marker.unlink()
    path.rmdir()


def failures(text: str) -> dict:
    summary = text[text.rfind('=== summary'):] if '=== summary' in text else ''
    steps = [line.split()[0] for line in summary.splitlines()[1:] if 'FAILED' in line]
    tests = sorted(set(re.findall(r'^FAILED (tests/\S+?)(?:::| )', text, re.M)))  # pytest summary records
    tests += sorted(set(re.findall(r'^\s*(?:✖|not ok \d+ -) .*?(test/[\w./-]+\.test\.mjs)', text, re.M)))  # node --test
    tests += sorted(set(re.findall(r'^FAIL (test/[\w./-]+\.mjs)', text, re.M)))     # test-files.mjs
    tests += sorted(set(re.findall(
        r'^(?:failed|timeout|killed \(out of memory\?\)|signal \S+)\s+(test/[\w./-]+\.mjs)', text, re.M)))
    exit_code = re.findall(r'^exit=(\d+)', text, re.M)
    return {'summary': summary.strip(), 'failed_steps': steps, 'failed_tests': sorted(set(tests)),
            'exit': int(exit_code[-1]) if exit_code else None}


def owner_of(test: str, sha: str) -> str:
    path = test.split('::')[0]
    rel = path if path.startswith('tests/') else f'ts-host/{path}'
    return git('log', '-1', '--format=%h %s', sha, '--', rel, check=False) or 'unknown'


def open_full_check_requests() -> list[tuple[str, str]]:
    out = []
    for rid in re.findall(r'── (\S+)\s+request', coord('open')):
        if '-pop-' not in rid:
            continue
        body = coord('show', rid)
        if FULL_CHECK.search(body):
            out.append((rid, body))
    return out


def contained(commit: str, sha: str) -> bool:
    return subprocess.run(['git', 'merge-base', '--is-ancestor', commit, sha], cwd=REPO,
                          capture_output=True).returncode == 0


def finish(state: dict) -> None:
    run = state['running']
    log = Path(run['log'])
    text = log.read_text(errors='replace') if log.exists() else ''
    result = failures(text)
    sha = run['sha']
    if result['exit'] is None or not result['summary']:
        # A full verdict requires both summary and exit marker. Keep last_sha,
        # answer nothing, retry current main, and alert every three interruptions.
        attempts = run.get('attempts', 1)
        git('worktree', 'remove', '--force', run['worktree'], check=False)
        clean_temporary(run)
        state.setdefault('history', []).append({**run, 'exit': result['exit'], 'incomplete': True, 'finished': time.time()})
        state['history'] = state['history'][-50:]
        state.pop('running')
        if attempts % 3 == 0:
            coord('send', '--force', '--to', 'pop', '--subject', f'Full main check {sha[:10]}: incomplete {attempts} times',
                  '--message', f'The full check of {sha[:10]} ended without a result {attempts} times; no verdict. '
                  f'Log (DGX): {log}. DGX is diagnosing.')
        state['retry'] = {'sha': sha, 'attempts': attempts}
        save(state)
        return
    owners = {t: owner_of(t, sha) for t in result['failed_tests']}
    lines = [f'Full main check of {sha[:10]} ({git("log", "-1", "--format=%s", sha)}): '
             + ('PASSED' if result['exit'] == 0 else f'FAILED (exit {result["exit"]})'),
             f'Command: {run["command"]}', f'Log (DGX): {log}', '', result['summary'] or '(no summary: run incomplete)']
    if owners:
        lines += ['', 'Failing tests (last commit touching the test file):'] + [f'- {t}: {o}' for t, o in owners.items()]
    message = '\n'.join(lines)
    if result['exit'] != 0:  # a pass is a status value, not a note (coordination protocol, owner 2026-10-12)
        coord('send', '--force', '--to', 'pop', '--subject', f'Full main check {sha[:10]}: failures', '--message', message)
    answered = []
    for rid, body in open_full_check_requests():
        commits = [c for c in COMMIT.findall(body.split('\n', 2)[-1]) if git('cat-file', '-t', c, check=False) == 'commit']
        if commits and all(contained(c, sha) for c in commits):
            coord('reply', rid, '-m', f'Covered by the standing full check of {sha[:10]} (contains {", ".join(commits)}).'
                  f'\n\n{message}')
            answered.append(rid)
    if owners:
        coord('send', '--force', '--to', 'all', '--subject', f'Full main check {sha[:10]}: {len(owners)} failing test file(s), '
              'owners please fix', '--message', '\n'.join(f'{t}: last touched by {o}' for t, o in owners.items())
              + f'\n\nLog (DGX): {log}')
    if log.exists() and Path(run['worktree']) in log.parents:  # a log inside the worktree is kept beside the others
        kept = BASE / f'{sha[:10]}.log'
        shutil.copy(log, kept)
        run['log'] = str(kept)
    git('worktree', 'remove', '--force', run['worktree'], check=False)
    clean_temporary(run)
    state.setdefault('history', []).append({**run, **{k: result[k] for k in ('exit', 'failed_steps', 'failed_tests')},
                                            'answered': answered, 'finished': time.time()})
    state['history'] = state['history'][-50:]
    state['last_sha'] = sha
    state.pop('running')
    save(state)


def tick(args) -> None:
    state = load()
    if state.get('running'):
        if unit_live(state['running']['unit']):
            return
        finish(state)
    subprocess.run(['git', 'fetch', '-q', 'origin'], cwd=REPO, check=False)
    sha = git('rev-parse', 'origin/main')
    retry = state.pop('retry', None)
    if sha != state.get('last_sha'):
        launch(state, sha)
        if retry and retry['sha'] == sha:
            state['running']['attempts'] = retry['attempts'] + 1
            save(state)


def status(args) -> None:
    print(json.dumps(load(), indent=1))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('tick')
    sub.add_parser('status')
    args = ap.parse_args()
    {'tick': tick, 'status': status}[args.cmd](args)


if __name__ == '__main__':
    main()
