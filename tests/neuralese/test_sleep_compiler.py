from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess
import sys
from unittest import mock

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / 'training' / 'neuralese'),
    str(REPO_ROOT / 'scripts' / 'neuralese_data'),
    str(REPO_ROOT / 'scripts'),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import check_machine_paths  # noqa: E402
from natlang_neuralese.compiler.hkb_bridge import HeldAdmission, ScopedExperienceKB  # noqa: E402
from natlang_neuralese.compiler.kb_overlay import default_deterministic_text_encoder  # noqa: E402
import sleep_compiler  # noqa: E402


def _make_domain(tmp_path: Path) -> Path:
    domain = tmp_path / 'domains' / 'software-engineering'
    for pkg in ('lang-python', 'net-http-tls', 'dev-git'):
        pdir = domain / 'packages' / pkg
        pdir.mkdir(parents=True)
        (pdir / 'SKILL.md').write_text(f'# {pkg}\n', encoding='utf-8')
        (pdir / 'natlang.json').write_text(
            json.dumps({
                'schema': 'natlang.package/v2',
                'name': f'sw-{pkg}',
                'version': '0.1.0',
                'domainPackage': {'domain': 'software-engineering', 'provides': [pkg], 'skill': 'SKILL.md'},
            }),
            encoding='utf-8',
        )
    kb_dir = domain / '.natlang' / 'kb'
    kb_dir.mkdir(parents=True)
    (kb_dir / 'store.json').write_text(
        json.dumps({
            'schema': 'natlang.project-kb/1',
            'updatedAt': '2026-12-20T00:00:00Z',
            'entries': [
                {
                    'recordId': 'kb_good_py',
                    'scope': 'pkg:lang-python',
                    'kind': 'repair',
                    'text': 'Use multiprocessing pool.starmap instead of pool.map for tuple arguments.',
                    'taskIds': ['py_task_0'],
                    'sourceGroups': ['grp_py_0'],
                    'weight': 1.2,
                    'uses': 3,
                    'observedLift': 0.75,
                    'createdAt': '2026-12-20T00:00:00Z',
                    'updatedAt': '2026-12-20T00:00:00Z',
                },
                {
                    'recordId': 'kb_bad_py',
                    'scope': 'pkg:lang-python',
                    'kind': 'repair',
                    'text': 'Harmful bad suggestion that always breaks tests.',
                    'taskIds': ['py_task_1'],
                    'sourceGroups': ['grp_py_1'],
                    'weight': 1.0,
                    'uses': 3,
                    'observedLift': -0.6,
                    'createdAt': '2026-12-20T00:00:00Z',
                    'updatedAt': '2026-12-20T00:00:00Z',
                },
                {
                    'recordId': 'kb_held_leak',
                    'scope': 'pkg:lang-python',
                    'kind': 'repair',
                    'text': 'Contaminated held-out lesson that must never reach HKB.',
                    'taskIds': ['held_excl_task'],
                    'sourceGroups': ['held_excl_grp'],
                    'weight': 1.0,
                    'uses': 2,
                    'observedLift': 0.9,
                    'createdAt': '2026-12-20T00:00:00Z',
                    'updatedAt': '2026-12-20T00:00:00Z',
                },
            ],
            'history': [],
        }),
        encoding='utf-8',
    )
    (domain / '.natlang' / 'exclusions.json').write_text(
        json.dumps({'excludedIds': ['held_excl_task', 'held_excl_grp']}),
        encoding='utf-8',
    )
    return domain


def _make_turn(text: str = 'ok') -> dict:
    return {
        'turn_index': 0,
        'messages': [{'role': 'system', 'content': 'sys'}, {'role': 'user', 'content': 'solve'}],
        'target': {'role': 'assistant', 'content': text},
    }


def _find_node() -> str:
    node = shutil.which('node')
    assert node, 'node binary must be available on PATH for consolidation test'
    return node


def test_sleep_compiler_end_to_end_isolation_hkb_and_consolidation(tmp_path: Path):
    domain = _make_domain(tmp_path)

    # Pre-seed fresh weights for net-http-tls at trained_episode_count=10
    net_weights = domain / 'packages' / 'net-http-tls' / '.natlang' / 'weights'
    net_weights.mkdir(parents=True)
    (net_weights / 'adapter.safetensors').write_bytes(b'fake-lora-weights')
    (net_weights / 'manifest.json').write_text(
        json.dumps({
            'schema': 'natlang.package-weights-manifest/1',
            'package_id': 'net-http-tls',
            'trained_episode_count': 10,
            'episode_count': 10,
            'status': 'trained',
        }),
        encoding='utf-8',
    )

    # Real held_eval-compatible manifest (`pool` + `sha256` + `tasks` + `excluded_split_groups`)
    import hashlib

    held_dir = tmp_path / 'held-v4'
    held_dir.mkdir(parents=True)
    pool_path = held_dir / 'pool.jsonl'
    pool_text = (
        json.dumps({'id': 'manifest_held_task', 'split_group': 'manifest_held_grp'}) + '\n'
    )
    pool_path.write_text(pool_text, encoding='utf-8')
    held_manifest = held_dir / 'manifest.json'
    held_manifest.write_text(
        json.dumps({
            'pool': {
                'path': str(pool_path),
                'sha256': hashlib.sha256(pool_text.encode('utf-8')).hexdigest(),
            },
            'tasks': [{'id': 'manifest_held_task'}],
            'excluded_split_groups': ['manifest_held_grp'],
        }),
        encoding='utf-8',
    )

    # Run 1 (converted layout): 8 passing lang-python + 2 verified OPSD twins + held/failing noise
    # plus 12 passing net-http-tls (growth=2 < 10 -> still fresh) and 5 passing dev-git (< 10)
    run1 = tmp_path / 'runs' / 'evolve-01'
    conv1 = run1 / 'converted'
    conv1.mkdir(parents=True)

    exec_rows = []
    for i in range(8):
        exec_rows.append({
            'schema': 'natlang.rollout/1',
            'episode_id': f'py_pass_{i}',
            'task_id': f'py_task_{i}',
            'source_group': f'grp_py_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'reward': 1.0,
            'mounted_packages': ['lang-python'],
            'exercised_capabilities': ['pytest', 'multiprocessing'],
            'turns': [_make_turn(f'py pass {i}')],
        })
    # Failed initial attempts paired with OPSD twins below
    for i in range(2):
        exec_rows.append({
            'schema': 'natlang.rollout/1',
            'episode_id': f'py_fail_{i}',
            'task_id': f'py_repair_task_{i}',
            'source_group': f'grp_repair_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': False,
            'reward': 0.0,
            'mounted_packages': ['lang-python'],
            'turns': [_make_turn('fail')],
        })
    # Contaminated / non-train rows that MUST be dropped fail-closed
    exec_rows.extend([
        {
            'schema': 'natlang.rollout/1',
            'episode_id': 'held_split_ep',
            'task_id': 'py_task_holdout',
            'source_group': 'grp_holdout',
            'domain': 'software-engineering',
            'split': 'holdout',
            'passed': True,
            'mounted_packages': ['lang-python'],
            'turns': [_make_turn('holdout')],
        },
        {
            'schema': 'natlang.rollout/1',
            'episode_id': 'excl_task_ep',
            'task_id': 'held_excl_task',
            'source_group': 'grp_ok',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'mounted_packages': ['lang-python'],
            'turns': [_make_turn('excl')],
        },
        {
            'schema': 'natlang.rollout/1',
            'episode_id': 'manifest_held_ep',
            'task_id': 'clean_tid',
            'source_group': 'manifest_held_grp',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'mounted_packages': ['lang-python'],
            'turns': [_make_turn('manifest held')],
        },
    ])
    for i in range(12):
        exec_rows.append({
            'schema': 'natlang.rollout/1',
            'episode_id': f'net_pass_{i}',
            'task_id': f'net_task_{i}',
            'source_group': f'grp_net_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'mounted_packages': ['net-http-tls'],
            'turns': [_make_turn(f'net {i}')],
        })
    for i in range(5):
        exec_rows.append({
            'schema': 'natlang.rollout/1',
            'episode_id': f'git_pass_{i}',
            'task_id': f'git_task_{i}',
            'source_group': f'grp_git_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'mounted_packages': ['dev-git'],
            'turns': [_make_turn(f'git {i}')],
        })
    (conv1 / 'executor_rollouts.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in exec_rows),
        encoding='utf-8',
    )

    twins = [
        {
            'schema': 'natlang.opsd-evolve-twin/1',
            'task_id': f'py_repair_task_{i}',
            'source_group': f'grp_repair_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'failed_attempt_id': f'py_fail_{i}',
            'verified_retry_attempt_id': f'py_retry_{i}',
            'answers_withheld': True,
            'diagnostic_facts': [{'kind': 'attempt_feedback', 'text': 'TypeError on tuple arg'}],
            'student_turns': [{'turn_index': 0, 'verified': False, 'prompt': [], 'target': {}}],
            'verified_retry_turns': [
                {'turn_index': 0, 'verified': False, 'prompt': [{'role': 'user', 'content': 'bad'}], 'target': {'role': 'assistant', 'content': 'drop'}},
                {'turn_index': 1, 'verified': True, 'prompt': [{'role': 'user', 'content': 'fix'}], 'target': {'role': 'assistant', 'content': 'starmap'}},
            ],
        }
        for i in range(2)
    ]
    (conv1 / 'opsd_twins.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in twins),
        encoding='utf-8',
    )
    (conv1 / 'adaptation_meta_rows.jsonl').write_text(
        json.dumps({'split': 'train', 'task_id': 'py_task_0', 'source_group': 'grp_py_0', 'method': 'kb', 'admitted': True, 'pass_lift': 1, 'after_cost_tokens': 1200}) + '\n',
        encoding='utf-8',
    )

    # Run 2 (discovered via --runs-glob): 1 verified OPSD repair segment for lang-python (brings total to 11!)
    run2 = tmp_path / 'runs' / 'evolve-02'
    run2.mkdir(parents=True)
    (run2 / 'opsd_repair_segments.jsonl').write_text(
        json.dumps({
            'schema': 'natlang.rollout/1',
            'source_schema': 'natlang.opsd-repair/1',
            'episode_id': 'opsd-repair:py_retry_extra',
            'task_id': 'py_repair_extra',
            'source_group': 'grp_repair_extra',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'answers_withheld': True,
            'mounted_packages': ['lang-python'],
            'turns': [_make_turn('starmap extra')],
        }) + '\n',
        encoding='utf-8',
    )

    report_path = tmp_path / 'sleep_report.json'
    rc = sleep_compiler.main([
        '--domain', str(domain),
        '--run-dir', str(run1),
        '--runs-glob', str(tmp_path / 'runs' / 'evolve-*'),
        '--manifest', str(held_manifest),
        '--min-package-episodes', '10',
        '--lora-rank', '48',
        '--dry-run-train',
        '--refresh-hkb',
        '--node-bin', _find_node(),
        '--report-out', str(report_path),
    ])
    assert rc == 0
    report = json.loads(report_path.read_text(encoding='utf-8'))

    # 1. Verify ready package selection & isolation
    assert [p['package_id'] for p in report['packages_ready_for_lora']] == ['lang-python']
    py_ready = report['packages_ready_for_lora'][0]
    assert py_ready['verified_episodes'] == 11
    assert py_ready['verified_pass_episodes'] == 8
    assert py_ready['opsd_repair_episodes'] == 3
    assert py_ready['lora_rank'] == 48
    assert py_ready['status'] == 'dry_run'
    assert py_ready['reason'] == 'missing_weights'
    assert any('memory_ledger.py' in arg for arg in py_ready['train_command'])
    assert any('exp0_sft.py' in arg for arg in py_ready['train_command'])
    assert '--lora-rank' in py_ready['train_command']
    assert '48' in py_ready['train_command']

    assert report['package_summaries']['net-http-tls']['reason'] == 'weights_fresh'
    assert report['package_summaries']['dev-git']['reason'] == 'insufficient_episodes'
    assert report['dropped_excluded'] >= 3

    # Verify per-package JSONL dataset & manifest contents
    ds_path = domain / 'packages' / 'lang-python' / '.natlang' / 'weights' / 'package_train_episodes.jsonl'
    mf_path = domain / 'packages' / 'lang-python' / '.natlang' / 'weights' / 'manifest.json'
    assert ds_path.is_file()
    assert mf_path.is_file()
    ds_rows = [json.loads(line) for line in ds_path.read_text(encoding='utf-8').splitlines() if line.strip()]
    assert len(ds_rows) == 11
    assert all(r['split'] == 'train' and r['passed'] is True for r in ds_rows)
    assert not any(r['task_id'] in {'held_excl_task', 'py_task_holdout'} for r in ds_rows)
    assert not any(r['source_group'] in {'held_excl_grp', 'manifest_held_grp'} for r in ds_rows)
    # Mislabelled verified=False retry turn must have been stripped fail-closed
    twin_rows = [r for r in ds_rows if r['episode_id'] == 'opsd-repair:py_retry_0']
    assert len(twin_rows) == 1
    assert len(twin_rows[0]['turns']) == 1
    assert twin_rows[0]['turns'][0]['verified'] is True

    manifest_data = json.loads(mf_path.read_text(encoding='utf-8'))
    assert manifest_data['trained_episode_count'] == 0, 'dry_run must not falsely mark weights as trained'

    # 2. Verify HKB overlay and adaptation-priors.json refresh
    assert report['hkb_refreshed'] is True
    assert report['hkb_entries'] == 1
    overlay_path = domain / '.natlang' / 'hkb' / 'hkb_overlay.sqlite'
    assert overlay_path.is_file()
    enc = default_deterministic_text_encoder(key_dim=128, value_dim=256)
    q_key, _, _ = enc('multiprocessing pool starmap tuple arguments')
    kb = ScopedExperienceKB(
        overlay_path,
        admission=HeldAdmission(known=frozenset({'py_task_0'}), excluded=frozenset({'held_excl_task'})),
        readonly=True,
    )
    try:
        hits, _ = kb.retrieve(q_key, scopes=['pkg:lang-python'], threshold=0.0, top_k=8)
        assert [h.record_id for h in hits] == ['kb_good_py']
    finally:
        kb.close()

    priors_path = domain / '.natlang' / 'adaptation-priors.json'
    assert priors_path.is_file()
    priors = json.loads(priors_path.read_text(encoding='utf-8'))
    assert priors['methods']['kb']['admissionRate'] == 1.0

    # 3. Verify Layer-1 KB consolidation ran and graduated/pruned
    assert report['kb_compacted']['ran'] is True
    assert report['kb_compacted']['ok'] is True
    comp_rep = report['kb_compacted']['report']
    assert len(comp_rep['graduated']) == 1
    assert len(comp_rep['pruned']) == 1
    remaining_kb = json.loads((domain / '.natlang' / 'kb' / 'store.json').read_text(encoding='utf-8'))['entries']
    assert not any(e['recordId'] == 'kb_bad_py' for e in remaining_kb)

    # 4. Verify structured clusters in sleep-pass report
    cluster_by_id = {c['cluster_id']: c for c in report['clusters']}
    assert cluster_by_id['pkg:lang-python']['verified_episodes'] == 11
    assert cluster_by_id['pkg:lang-python']['ready_for_lora'] is True
    assert 'pytest' in cluster_by_id['pkg:lang-python']['top_capabilities']


def test_sleep_compiler_retriggers_on_episode_growth_and_updates_manifest_on_train(tmp_path: Path):
    domain = _make_domain(tmp_path)
    # Existing weights trained on 10 episodes; new run has 20 verified episodes -> growth == 10 triggers rebuild
    weights_dir = domain / 'packages' / 'net-http-tls' / '.natlang' / 'weights'
    weights_dir.mkdir(parents=True)
    (weights_dir / 'adapter.safetensors').write_bytes(b'v1')
    (weights_dir / 'manifest.json').write_text(
        json.dumps({
            'schema': 'natlang.package-weights-manifest/1',
            'package_id': 'net-http-tls',
            'trained_episode_count': 10,
            'status': 'trained',
        }),
        encoding='utf-8',
    )

    run_dir = tmp_path / 'run-growth'
    run_dir.mkdir(parents=True)
    rows = [
        {
            'schema': 'natlang.train.executor/v1',
            'attemptId': f'net_ep_{i}',
            'taskId': f'net_t_{i}',
            'sourceGroup': f'net_sg_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'reward': 1.0,
            'mountedPackages': ['net-http-tls'],
            'trajectory': [_make_turn(f'tls {i}')],
        }
        for i in range(20)
    ]
    (run_dir / 'executor_trajectories.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in rows),
        encoding='utf-8',
    )

    # Fail-closed: --train-adapters without --base-model/--checkpoint raises ValueError
    with pytest.raises(ValueError, match='--base-model'):
        sleep_compiler.run_sleep_compile(
            domain_root=domain,
            run_dirs=[run_dir],
            train_adapters=True,
            run_consolidate=False,
        )

    # Successful mocked trainer updates status='trained' and trained_episode_count=20
    with mock.patch.object(
        sleep_compiler.subprocess,
        'run',
        return_value=subprocess.CompletedProcess(args=['train'], returncode=0, stdout='ok', stderr=''),
    ) as m_run:
        report = sleep_compiler.run_sleep_compile(
            domain_root=domain,
            run_dirs=[run_dir],
            train_adapters=True,
            base_model='models/base',
            checkpoint='models/ckpt.pt',
            run_consolidate=False,
        )
    assert m_run.call_count == 1
    assert [p['package_id'] for p in report['packages_ready_for_lora']] == ['net-http-tls']
    assert report['packages_ready_for_lora'][0]['reason'] == 'episode_growth'
    assert report['packages_ready_for_lora'][0]['episode_growth'] == 10
    assert report['packages_ready_for_lora'][0]['status'] == 'trained'

    mf = json.loads((weights_dir / 'manifest.json').read_text(encoding='utf-8'))
    assert mf['status'] == 'trained'
    assert mf['trained_episode_count'] == 20

    # Immediate re-run with same 20 episodes sees weights_fresh and does NOT retrigger
    report2 = sleep_compiler.run_sleep_compile(
        domain_root=domain,
        run_dirs=[run_dir],
        run_consolidate=False,
    )
    assert report2['packages_ready_for_lora'] == []
    assert report2['package_summaries']['net-http-tls']['reason'] == 'weights_fresh'


def test_sleep_compiler_failed_trainer_preserves_previous_count_fail_closed(tmp_path: Path):
    domain = _make_domain(tmp_path)
    run_dir = tmp_path / 'run-fail'
    run_dir.mkdir()
    rows = [
        {
            'schema': 'natlang.rollout/1',
            'episode_id': f'ep_{i}',
            'task_id': f't_{i}',
            'source_group': f'sg_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'mounted_packages': ['dev-git'],
            'turns': [_make_turn(f'git {i}')],
        }
        for i in range(10)
    ]
    (run_dir / 'executor_rollouts.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in rows),
        encoding='utf-8',
    )

    with mock.patch.object(
        sleep_compiler.subprocess,
        'run',
        return_value=subprocess.CompletedProcess(args=['train'], returncode=2, stdout='', stderr='boom'),
    ):
        with pytest.raises(RuntimeError, match='Adapter training failed'):
            sleep_compiler.run_sleep_compile(
                domain_root=domain,
                run_dirs=[run_dir],
                train_adapters=True,
                base_model='models/base',
                checkpoint='models/ckpt.pt',
                run_consolidate=False,
            )

    mf = json.loads((domain / 'packages' / 'dev-git' / '.natlang' / 'weights' / 'manifest.json').read_text(encoding='utf-8'))
    assert mf['status'] == 'train_failed'
    assert mf['trained_episode_count'] == 0


def test_sleep_compiler_contains_no_machine_paths():
    for rel in ('scripts/neuralese_data/sleep_compiler.py', 'tests/neuralese/test_sleep_compiler.py'):
        text = (REPO_ROOT / rel).read_text(encoding='utf-8')
        assert not check_machine_paths.PATTERN.search(text), f'machine path found in {rel}'
