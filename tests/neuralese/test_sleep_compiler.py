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
                'include': ['SKILL.md'],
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
                    'taskIds': ['py_task_0', 'py_task_2'],
                    'sourceGroups': ['grp_py_0', 'grp_py_2'],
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
        '--test-trigram-encoder',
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

    # Verify per-package JSONL dataset & sleep_state.json contents (manifest.json must NOT be clobbered on dry-run)
    ds_path = domain / 'packages' / 'lang-python' / '.natlang' / 'weights' / 'package_train_episodes.jsonl'
    state_path = domain / 'packages' / 'lang-python' / '.natlang' / 'weights' / 'sleep_state.json'
    mf_path = domain / 'packages' / 'lang-python' / '.natlang' / 'weights' / 'manifest.json'
    assert ds_path.is_file()
    assert state_path.is_file()
    assert not mf_path.exists(), 'dry_run must not write a fake manifest.json'
    assert str(domain / 'packages' / 'lang-python' / '.natlang' / 'weights' / 'factors') in py_ready['train_command']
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

    state_data = json.loads(state_path.read_text(encoding='utf-8'))
    assert state_data['schema'] == 'natlang.sleep-compiler-state/1'
    assert state_data['trained_episode_count'] == 0, 'dry_run must not falsely mark weights as trained'

    # 2. Verify HKB overlay and adaptation-priors.json refresh
    assert report['hkb_refreshed'] is True
    assert report['hkb_entries'] == 1
    overlay_path = domain / '.natlang' / 'hkb' / 'hkb_overlay.sqlite'
    assert overlay_path.is_file()
    enc = default_deterministic_text_encoder(key_dim=128, value_dim=256)
    q_key, _, _ = enc('multiprocessing pool starmap tuple arguments')
    kb = ScopedExperienceKB(
        overlay_path,
        admission=HeldAdmission(known=frozenset({'py_task_0', 'py_task_2'}), excluded=frozenset({'held_excl_task'})),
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


def _sample_native_identity() -> dict[str, str]:
    import hashlib

    return {
        'architecture': 'lfm3',
        'checkpoint_sha256': hashlib.sha256(b'test-lfm3-checkpoint').hexdigest(),
        'embedding_weight_sha256': hashlib.sha256(b'test-lfm3-embedding').hexdigest(),
        'tokenizer_fingerprint': hashlib.sha256(b'test-lfm3-tokenizer').hexdigest(),
    }


def _write_synthetic_factors_dir(
    factors_dir: Path,
    *,
    base_identity: dict[str, str],
    rank: int = 4,
    alpha: float = 4.0,
    as_pt: bool = False,
) -> tuple[dict, dict[str, float]]:
    import hashlib
    import torch
    from safetensors.torch import save_file

    factors_dir.mkdir(parents=True, exist_ok=True)
    gen = torch.Generator().manual_seed(17)
    raw_tensors = {
        'lora_A.model.layers.0.self_attn.q_proj.weight': torch.randn((rank, 16), generator=gen, dtype=torch.float32),
        'lora_B.model.layers.0.self_attn.q_proj.weight': torch.randn((32, rank), generator=gen, dtype=torch.float32) * 0.05,
        'lora_A.model.layers.0.feed_forward.w2.weight': torch.randn((rank, 24), generator=gen, dtype=torch.float32),
        'lora_B.model.layers.0.feed_forward.w2.weight': torch.randn((16, rank), generator=gen, dtype=torch.float32) * 0.05,
        # Trainable Neuralese rows may accompany exp0_sft factor exports and must be ignored by free-lora packaging
        'trainable_rows.rows': torch.zeros((4, 16), dtype=torch.float32),
        'trainable_rows.token_ids': torch.tensor([1, 2, 3, 4], dtype=torch.int64),
    }
    scales = {
        'model.layers.0.self_attn.q_proj.weight': alpha / float(rank),
        'model.layers.0.feed_forward.w2.weight': alpha / float(rank),
    }
    if as_pt:
        fname = 'lora_factors.pt'
        fpath = factors_dir / fname
        torch.save(raw_tensors, fpath)
    else:
        fname = 'adapter_factors_fp32.safetensors'
        fpath = factors_dir / fname
        save_file(raw_tensors, str(fpath), metadata={'format': 'pt'})

    file_sha = hashlib.sha256(fpath.read_bytes()).hexdigest()
    eff_sha = hashlib.sha256(f'{base_identity["checkpoint_sha256"]}:{file_sha}'.encode('utf-8')).hexdigest()
    policy_manifest = {
        'schema': 'natlang.lfm3-adapter-factors/1',
        'learner_step': 12,
        'base_checkpoint_sha256': base_identity['checkpoint_sha256'],
        'effective_policy_sha256': eff_sha,
        'adapter_factors_file': fname,
        'adapter_factors_sha256': file_sha,
        'adapter_spec': {
            'target_families': ['self_attn.q_proj', 'feed_forward.w2'],
            'rank': rank,
            'alpha': alpha,
            'dropout': 0.0,
            'gate_rank': None,
            'dtype': 'float32',
            'trainable_rows': True,
        },
        'scales': scales,
        'objective_version': 'sft_ambient_v1',
        'has_trainable_rows': True,
    }
    (factors_dir / 'policy_manifest.json').write_text(json.dumps(policy_manifest, indent=2), encoding='utf-8')
    return raw_tensors, scales


def test_sleep_compiler_retriggers_on_episode_growth_and_updates_manifest_on_train(tmp_path: Path):
    domain = _make_domain(tmp_path)
    identity = _sample_native_identity()
    # Existing weights trained on 10 episodes; new run has 20 verified episodes -> growth == 10 triggers rebuild
    weights_dir = domain / 'packages' / 'net-http-tls' / '.natlang' / 'weights'
    weights_dir.mkdir(parents=True)
    (weights_dir / 'adapter.safetensors').write_bytes(b'v1')
    (weights_dir / 'sleep_state.json').write_text(
        json.dumps({
            'schema': 'natlang.sleep-compiler-state/1',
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
            hkb_test_trigram_encoder=True,
            run_consolidate=False,
        )

    # Mocked trainer exports factors into `--export-factors-dir` -> automatic packaging into `.nnt` + `manifest.json` + `result.json` + `sleep_state.json`
    def _fake_train(cmd, **kwargs):
        idx = cmd.index('--export-factors-dir')
        fdir = Path(cmd[idx + 1])
        _write_synthetic_factors_dir(fdir, base_identity=identity, rank=4, alpha=4.0, as_pt=False)
        return subprocess.CompletedProcess(args=cmd, returncode=0, stdout='ok', stderr='')

    with mock.patch.object(sleep_compiler.subprocess, 'run', side_effect=_fake_train) as m_run:
        report = sleep_compiler.run_sleep_compile(
            domain_root=domain,
            run_dirs=[run_dir],
            train_adapters=True,
            lora_rank=4,
            base_model='models/base',
            checkpoint='models/ckpt.pt',
            base_native_identity=identity,
            hkb_test_trigram_encoder=True,
            run_consolidate=False,
        )
    assert m_run.call_count == 1
    assert [p['package_id'] for p in report['packages_ready_for_lora']] == ['net-http-tls']
    ready = report['packages_ready_for_lora'][0]
    assert ready['reason'] == 'episode_growth'
    assert ready['episode_growth'] == 10
    assert ready['status'] == 'trained'
    assert ready['artifact_id'].startswith('nnt1_')
    assert (weights_dir / 'artifacts' / f"{ready['artifact_id']}.nnt").is_file()

    mf = json.loads((weights_dir / 'manifest.json').read_text(encoding='utf-8'))
    assert mf['schema'] == 'natlang.adapters/v1'
    assert mf['artifacts'][0]['artifact'] == ready['artifact_id']
    res = json.loads((weights_dir / 'result.json').read_text(encoding='utf-8'))
    assert res['schema'] == 'natlang.tune.build-result/1'
    assert res['artifacts'][0]['artifact'] == ready['artifact_id']
    st = json.loads((weights_dir / 'sleep_state.json').read_text(encoding='utf-8'))
    assert st['status'] == 'trained'
    assert st['trained_episode_count'] == 20
    assert st['artifact_id'] == ready['artifact_id']
    # Post-release scratch cleanup: weights_dir must NOT retain bulky training datasets, chains, or raw factors
    assert not (weights_dir / 'package_train_episodes.jsonl').exists()
    assert not (weights_dir / 'chains_train.pkl').exists()
    assert not (weights_dir / 'factors').exists()
    assert not (weights_dir / 'adapter').exists()

    # Immediate re-run with same 20 episodes sees weights_fresh (checking sleep_state.json + manifest/result + .nnt) and does NOT retrigger
    report2 = sleep_compiler.run_sleep_compile(
        domain_root=domain,
        run_dirs=[run_dir],
        hkb_test_trigram_encoder=True,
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
                hkb_test_trigram_encoder=True,
                run_consolidate=False,
            )

    wdir = domain / 'packages' / 'dev-git' / '.natlang' / 'weights'
    assert not (wdir / 'manifest.json').exists(), 'failed train must never write a broken manifest.json'
    st = json.loads((wdir / 'sleep_state.json').read_text(encoding='utf-8'))
    assert st['status'] == 'train_failed'
    assert st['trained_episode_count'] == 0


def test_export_lora_factors_to_weight_release_cross_language_roundtrip(tmp_path: Path):
    """Real cross-language round-trip: Python `.nnt` + `manifest.json` + `result.json` -> native_adapters + Node ts-host."""
    import torch
    from natlang_neuralese.export.native_hf import packed_slot_rank
    from natlang_neuralese.model.native_adapters import lowrank_factors, resolve_adapters
    from natlang_neuralese.model.native_artifact import decode_native_tensor_artifact
    from natlang_neuralese.serve.store import TensorStore

    domain = _make_domain(tmp_path)
    identity = _sample_native_identity()

    # 1. Fail-closed checks: never fabricate NativeModelIdentity hashes, reject checksum or checkpoint mismatch
    pt_factors_dir = tmp_path / 'exported-pt-factors'
    raw_tensors, _ = _write_synthetic_factors_dir(pt_factors_dir, base_identity=identity, rank=4, alpha=8.0, as_pt=True)
    py_weights_dir = domain / 'packages' / 'lang-python' / '.natlang' / 'weights'

    with pytest.raises(ValueError, match='NativeModelIdentity'):
        sleep_compiler.export_lora_factors_to_weight_release(
            factors_dir=pt_factors_dir,
            weights_dir=py_weights_dir,
            package_id='lang-python',
            domain='software-engineering',
        )

    wrong_identity = {**identity, 'checkpoint_sha256': 'f' * 64}
    with pytest.raises(ValueError, match='checkpoint_sha256'):
        sleep_compiler.export_lora_factors_to_weight_release(
            factors_dir=pt_factors_dir,
            weights_dir=py_weights_dir,
            package_id='lang-python',
            domain='software-engineering',
            base_native_identity=wrong_identity,
        )

    # 2. Export real `.nnt` + sealed `manifest.json` + `result.json` + `sleep_state.json` from `lora_factors.pt`
    exported = sleep_compiler.export_lora_factors_to_weight_release(
        factors_dir=pt_factors_dir,
        weights_dir=py_weights_dir,
        package_id='lang-python',
        domain='software-engineering',
        base_native_identity=identity,
        trained_episode_count=14,
        dataset_sha256='a' * 64,
    )
    artifact_id = exported['artifact_id']
    assert artifact_id.startswith('nnt1_')
    artifact_path = py_weights_dir / 'artifacts' / f'{artifact_id}.nnt'
    manifest_path = py_weights_dir / 'manifest.json'
    result_path = py_weights_dir / 'result.json'
    sleep_state_path = py_weights_dir / 'sleep_state.json'
    assert artifact_path.is_file()
    assert manifest_path.is_file()
    assert result_path.is_file()
    assert sleep_state_path.is_file()

    # 3. Verify Python serving contract (`decode_native_tensor_artifact`, `resolve_adapters`, `lowrank_factors`, `packed_slot_rank`)
    decoded_art, decoded_id = decode_native_tensor_artifact(artifact_path.read_bytes())
    assert decoded_id == artifact_id
    assert decoded_art.kind == 'adapter-coefficients'
    spec = decoded_art.provenance['adapter_spec']
    assert spec['kind'] == 'free-lora'
    assert spec['rank'] == 4
    assert spec['alpha'] == 8.0
    assert packed_slot_rank([spec]) == 4

    store = TensorStore()
    store.put_native_tensor_artifact(decoded_art)

    class _StubEngine:
        native_identity = identity
        native_target_shapes = {
            'port.hf.model.layers.0.self_attn.q_proj.weight': (32, 16),
            'port.hf.model.layers.0.feed_forward.w2.weight': (16, 24),
        }

    _StubEngine.store = store
    resolved = resolve_adapters(_StubEngine(), [{'id': artifact_id, 'scale': 1.0}])
    lr = lowrank_factors(resolved)
    b_q, a_q = lr['port.hf.model.layers.0.self_attn.q_proj.weight']
    expected_delta_q = (8.0 / 4.0) * (
        raw_tensors['lora_B.model.layers.0.self_attn.q_proj.weight']
        @ raw_tensors['lora_A.model.layers.0.self_attn.q_proj.weight']
    )
    assert torch.allclose(b_q @ a_q, expected_delta_q, atol=1e-5)

    # 4. Also verify standalone CLI `--package-factors-dir` on safetensors export into `net-http-tls`
    st_factors_dir = tmp_path / 'exported-st-factors'
    _write_synthetic_factors_dir(st_factors_dir, base_identity=identity, rank=4, alpha=4.0, as_pt=False)
    id_json = tmp_path / 'base_identity.json'
    id_json.write_text(json.dumps(identity), encoding='utf-8')
    rc = sleep_compiler.main([
        '--package-factors-dir', str(st_factors_dir),
        '--domain', str(domain),
        '--package-id', 'net-http-tls',
        '--base-identity-json', str(id_json),
        '--trained-episode-count', '18',
    ])
    assert rc == 0
    net_weights_dir = domain / 'packages' / 'net-http-tls' / '.natlang' / 'weights'
    assert (net_weights_dir / 'manifest.json').is_file()
    assert (net_weights_dir / 'result.json').is_file()
    assert (net_weights_dir / 'sleep_state.json').is_file()

    # Create a pending-only package dir (sleep_state.json only) to confirm resolveAutoWeightsPath skips it
    git_weights_dir = domain / 'packages' / 'dev-git' / '.natlang' / 'weights'
    git_weights_dir.mkdir(parents=True)
    (git_weights_dir / 'sleep_state.json').write_text(
        json.dumps({'schema': 'natlang.sleep-compiler-state/1', 'package_id': 'dev-git', 'status': 'dry_run', 'trained_episode_count': 0}),
        encoding='utf-8',
    )

    # 5. Real Node cross-language verification: `validateManifest`, `parseManifest`, `loadProgramWeights` + `.nnt` hydration, and `resolveAutoWeightsPath`
    node_script = r"""
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [repoRoot, domainRoot, weightsDir, manifestPath, artifactId] = process.argv.slice(1);
const mod = (rel) => import(pathToFileURL(`${repoRoot}/${rel}`).href);

const { parseManifest, validateManifest } = await mod('ts-host/dist/adaptation/weights/manifest.js');
const { loadProgramWeights } = await mod('ts-host/dist/adaptation/weights/program-weights.js');
const { MemoryNeuraleseStore } = await mod('ts-host/dist/native/neuralese-store.js');
const { resolveAutoWeightsPath } = await mod('ts-host/dist/evolution/agent-runner.js');

// A. Exact manifest.json validation (including cross-language SHA-256 digest verification)
const rawManifest = readFileSync(manifestPath, 'utf8');
const parsed = JSON.parse(rawManifest);
validateManifest(parsed);
const sealed = parseManifest(rawManifest);
assert.equal(sealed.schema, 'natlang.adapters/v1');
assert.equal(sealed.artifacts.length, 1);
assert.equal(sealed.artifacts[0].artifact, artifactId);
assert.equal(sealed.artifacts[0].parameterization, 'free-lora');
assert.equal(sealed.artifacts[0].rank, 4);

// B. loadProgramWeights from weightsDir (result.json) AND manifestPath (manifest.json) hydrates & verifies `.nnt` in store
for (const source of [weightsDir, manifestPath]) {
  const store = new MemoryNeuraleseStore();
  const binding = await loadProgramWeights(source, { store, executor: sealed.base, strict: true });
  assert.equal(binding.isProgramWide, true);
  assert.equal(await store.hasNativeTensorArtifact(artifactId), true, `store must hydrate ${artifactId} from ${source}`);
  const storedArt = await store.getNativeTensorArtifact(artifactId);
  assert.equal(storedArt.id, artifactId);
  assert.equal(storedArt.metadata.kind, 'adapter-coefficients');
  const stack = binding.resolve('evolveDomainExecutor', undefined, null);
  assert.equal(stack.status, 'ready');
  assert.equal(stack.binding, 'program');
  assert.deepEqual(stack.effective.map((e) => ({ id: e.id, scale: e.scale, node: e.node })), [
    { id: artifactId, scale: 1, node: 'tree:' },
  ]);
}

// C. agent-runner.ts resolveAutoWeightsPath selects the packaged weights dir and skips pending-only packages
assert.equal(resolveAutoWeightsPath(domainRoot, ['lang-python']), weightsDir);
assert.equal(resolveAutoWeightsPath(domainRoot, ['dev-git']), undefined);
assert.equal(resolveAutoWeightsPath(domainRoot, ['dev-git', 'lang-python']), weightsDir);
assert.equal(resolveAutoWeightsPath(domainRoot, ['lang-python'], '/explicit/override'), undefined);
console.log(JSON.stringify({ ok: true, artifactId, digest: sealed.digest }));
"""
    proc = subprocess.run(
        [_find_node(), '--input-type=module', '-e', node_script, str(REPO_ROOT), str(domain), str(py_weights_dir), str(manifest_path), artifact_id],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f'Node cross-language verification failed:\nSTDOUT: {proc.stdout}\nSTDERR: {proc.stderr}'
    node_out = json.loads(proc.stdout.strip())
    assert node_out['ok'] is True
    assert node_out['artifactId'] == artifact_id
    assert node_out['digest'] == exported['manifest_digest']


def test_sleep_compiler_work_dir_keeps_weights_dir_lean_and_cleans_scratch(tmp_path: Path):
    domain = _make_domain(tmp_path)
    work_dir = tmp_path / 'sleep-work'
    identity = _sample_native_identity()

    run_dir = tmp_path / 'run-work'
    run_dir.mkdir(parents=True)
    rows = [
        {
            'schema': 'natlang.rollout/1',
            'episode_id': f'py_ep_{i}',
            'task_id': f'py_t_{i}',
            'source_group': f'py_sg_{i}',
            'domain': 'software-engineering',
            'split': 'train',
            'passed': True,
            'mounted_packages': ['lang-python'],
            'turns': [_make_turn(f'py {i}')],
        }
        for i in range(10)
    ]
    (run_dir / 'executor_rollouts.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in rows),
        encoding='utf-8',
    )

    # 1. Dry-run with --work-dir puts dataset/chains/factors inside work_dir, leaving weights_dir with ONLY sleep_state.json
    report_path = tmp_path / 'work_dry_report.json'
    rc = sleep_compiler.main([
        '--domain', str(domain),
        '--run-dir', str(run_dir),
        '--work-dir', str(work_dir),
        '--dry-run-train',
        '--test-trigram-encoder',
        '--skip-consolidate',
        '--report-out', str(report_path),
    ])
    assert rc == 0
    weights_dir = domain / 'packages' / 'lang-python' / '.natlang' / 'weights'
    pkg_work = work_dir / 'software-engineering' / 'lang-python'
    assert (pkg_work / 'package_train_episodes.jsonl').is_file()
    assert not (weights_dir / 'package_train_episodes.jsonl').exists()
    assert not (weights_dir / 'chains_train.pkl').exists()
    assert sorted(p.name for p in weights_dir.iterdir()) == ['sleep_state.json']

    dry_rep = json.loads(report_path.read_text(encoding='utf-8'))
    train_cmd = dry_rep['packages_ready_for_lora'][0]['train_command']
    assert str(pkg_work / 'chains_train.pkl') in train_cmd
    assert str(pkg_work / 'factors') in train_cmd
    assert str(pkg_work / 'adapter') in train_cmd

    # 2. Pre-seed stray scratch files AND a superseded stale `.nnt` artifact in weights_dir and
    # verify export_lora_factors_to_weight_release removes all of them while keeping the new `.nnt`
    # and leaving an external factors_dir intact
    (weights_dir / 'package_train_episodes.jsonl').write_text('stray\n', encoding='utf-8')
    (weights_dir / 'chains_train.pkl').write_bytes(b'stray-pkl')
    (weights_dir / 'artifacts').mkdir(parents=True, exist_ok=True)
    stale_nnt = weights_dir / 'artifacts' / 'nnt1_superseded_stale_artifact.nnt'
    stale_nnt.write_bytes(b'stale-nnt')
    ext_factors = tmp_path / 'ext-factors'
    _write_synthetic_factors_dir(ext_factors, base_identity=identity, rank=4, alpha=4.0, as_pt=False)
    exported = sleep_compiler.export_lora_factors_to_weight_release(
        factors_dir=ext_factors,
        weights_dir=weights_dir,
        package_id='lang-python',
        domain='software-engineering',
        base_native_identity=identity,
        trained_episode_count=10,
    )
    assert 'package_train_episodes.jsonl' in exported['cleaned_scratch']
    assert 'chains_train.pkl' in exported['cleaned_scratch']
    assert 'artifacts/nnt1_superseded_stale_artifact.nnt' in exported['cleaned_scratch']
    assert not stale_nnt.exists()
    assert [p.name for p in (weights_dir / 'artifacts').glob('*.nnt')] == [f"{exported['artifact_id']}.nnt"]
    assert not (weights_dir / 'package_train_episodes.jsonl').exists()
    assert not (weights_dir / 'chains_train.pkl').exists()
    assert ext_factors.is_dir() and (ext_factors / 'policy_manifest.json').is_file()
    assert sorted(p.name for p in weights_dir.iterdir()) == [
        'artifacts',
        'manifest.json',
        'result.json',
        'sleep_state.json',
        'trainable_rows_fp32.safetensors',
    ]


def test_export_lora_preserves_peft_keys_scales_trainable_rows_and_sglang_cores(tmp_path: Path):
    """Verify zero silent weight dropping across PEFT keys, missing .weight suffixes, per-matrix scales,
    trainable_rows, AND exact SGLang FP32 `{module}.C` safetensors round-trip in Meta-Bank export.
    """
    import torch
    from safetensors.torch import load_file, save_file
    from natlang_neuralese.model.native_artifact import decode_native_tensor_artifact

    domain = _make_domain(tmp_path)
    identity = {
        'architecture': 'lfm3-test',
        'checkpoint_sha256': 'a' * 64,
        'embedding_weight_sha256': 'b' * 64,
        'tokenizer_fingerprint': 'c' * 64,
    }

    # Package 1: PEFT-style keys without .weight suffix + per-matrix scale override + trainable_rows
    fdir1 = tmp_path / 'factors_peft'
    fdir1.mkdir()
    gen = torch.Generator().manual_seed(11)
    q_a1 = torch.randn((4, 16), generator=gen, dtype=torch.float32)
    q_b1 = torch.randn((16, 4), generator=gen, dtype=torch.float32)
    k_a1 = torch.randn((4, 16), generator=gen, dtype=torch.float32)
    k_b1 = torch.randn((8, 4), generator=gen, dtype=torch.float32)
    v_a1 = torch.randn((4, 16), generator=gen, dtype=torch.float32)
    v_b1 = torch.randn((8, 4), generator=gen, dtype=torch.float32)
    rows_t = torch.randn((4, 16), generator=gen, dtype=torch.float32)
    ids_t = torch.tensor([100, 101, 102, 103], dtype=torch.int64)
    save_file(
        {
            'base_model.model.model.layers.0.self_attn.q_proj.lora_A.weight': q_a1,
            'base_model.model.model.layers.0.self_attn.q_proj.lora_B.weight': q_b1,
            'lora_A.model.layers.0.self_attn.k_proj': k_a1,
            'lora_B.model.layers.0.self_attn.k_proj': k_b1,
            'lora_A.model.layers.0.self_attn.v_proj.weight': v_a1,
            'lora_B.model.layers.0.self_attn.v_proj.weight': v_b1,
            'trainable_rows.rows': rows_t,
            'trainable_rows.token_ids': ids_t,
        },
        str(fdir1 / 'adapter_factors_fp32.safetensors'),
    )
    (fdir1 / 'policy_manifest.json').write_text(
        json.dumps({
            'adapter_factors_file': 'adapter_factors_fp32.safetensors',
            'adapter_spec': {'rank': 4, 'alpha': 4.0},
            'scales': {'model.layers.0.self_attn.k_proj': 2.5},
        }),
        encoding='utf-8',
    )
    wdir1 = domain / 'packages' / 'lang-python' / '.natlang' / 'weights'
    rel1 = sleep_compiler.export_lora_factors_to_weight_release(
        factors_dir=fdir1,
        weights_dir=wdir1,
        package_id='lang-python',
        domain='software-engineering',
        base_native_identity=identity,
        trained_episode_count=12,
    )
    assert rel1['parameter_count'] == 3
    assert rel1['weight_preservation_max_error'] < 1e-5
    assert rel1['trainable_rows_preserved'] is True
    tr_loaded = load_file(rel1['trainable_rows_path'])
    assert torch.allclose(tr_loaded['trainable_rows.rows'], rows_t)
    assert torch.equal(tr_loaded['trainable_rows.token_ids'], ids_t)
    art1, _ = decode_native_tensor_artifact(Path(rel1['artifact_path']).read_bytes())
    assert set(art1.provenance['adapter_spec']['parameter_names']) == {
        'port.hf.model.layers.0.self_attn.q_proj.weight',
        'port.hf.model.layers.0.self_attn.k_proj.weight',
        'port.hf.model.layers.0.self_attn.v_proj.weight',
    }
    # Verify per-matrix scale (2.5) was preserved into exported k_proj factors
    k_delta_in = 2.5 * (k_b1 @ k_a1)
    k_delta_out = art1.tensors['lora_B.port.hf.model.layers.0.self_attn.k_proj.weight'] @ art1.tensors['lora_A.port.hf.model.layers.0.self_attn.k_proj.weight']
    assert torch.allclose(k_delta_in, k_delta_out, atol=1e-5)

    # Package 2 -> build Meta-Bank -> verify SGLang shared_basis_fp32.safetensors + shared_basis_core_fp32.safetensors!
    fdir2 = tmp_path / 'factors_pkg2'
    fdir2.mkdir()
    save_file(
        {
            'lora_A.model.layers.0.self_attn.q_proj.weight': torch.randn((4, 16), generator=gen, dtype=torch.float32),
            'lora_B.model.layers.0.self_attn.q_proj.weight': torch.randn((16, 4), generator=gen, dtype=torch.float32),
            'lora_A.model.layers.0.self_attn.k_proj.weight': torch.randn((4, 16), generator=gen, dtype=torch.float32),
            'lora_B.model.layers.0.self_attn.k_proj.weight': torch.randn((8, 4), generator=gen, dtype=torch.float32),
            'lora_A.model.layers.0.self_attn.v_proj.weight': torch.randn((4, 16), generator=gen, dtype=torch.float32),
            'lora_B.model.layers.0.self_attn.v_proj.weight': torch.randn((8, 4), generator=gen, dtype=torch.float32),
        },
        str(fdir2 / 'adapter_factors_fp32.safetensors'),
    )
    wdir2 = domain / 'packages' / 'net-http-tls' / '.natlang' / 'weights'
    sleep_compiler.export_lora_factors_to_weight_release(
        factors_dir=fdir2,
        weights_dir=wdir2,
        package_id='net-http-tls',
        domain='software-engineering',
        base_native_identity=identity,
        trained_episode_count=12,
    )
    mb = sleep_compiler.build_or_update_domain_meta_bank(domain_root=domain, basis_rank=6)
    assert mb['built'] is True
    assert mb['shared_basis_verified_max_error'] < 1e-4
    assert Path(mb['shared_basis_path']).is_file()
    for pkg in ('lang-python', 'net-http-tls'):
        core_info = mb['shared_basis_cores'][pkg]
        assert core_info['sglang_ready'] is True
        st_path = Path(core_info['safetensors_path'])
        assert st_path.name == 'shared_basis_core_fp32.safetensors' and st_path.is_file()
        c_tensors = load_file(str(st_path))
        assert 'layers.0.qkv_proj.C' in c_tensors
        assert c_tensors['layers.0.qkv_proj.C'].dtype == torch.float32

    # Unrecognized lora_* key must fail closed rather than silently dropping trained weights!
    bad_dir = tmp_path / 'factors_bad'
    bad_dir.mkdir()
    save_file(
        {
            'lora_A.model.layers.0.self_attn.q_proj.weight': q_a1,
            'lora_B.model.layers.0.self_attn.q_proj.weight': q_b1,
            'weird_lora_extra_tensor': torch.ones((2, 2)),
        },
        str(bad_dir / 'adapter_factors_fp32.safetensors'),
    )
    with pytest.raises(ValueError, match='silently drop unrecognized LoRA'):
        sleep_compiler.export_lora_factors_to_weight_release(
            factors_dir=bad_dir,
            weights_dir=tmp_path / 'bad_out',
            package_id='bad',
            base_native_identity=identity,
        )


def test_sleep_compiler_contains_no_machine_paths():
    for rel in ('scripts/neuralese_data/sleep_compiler.py', 'tests/neuralese/test_sleep_compiler.py'):
        text = (REPO_ROOT / rel).read_text(encoding='utf-8')
        assert not check_machine_paths.PATTERN.search(text), f'machine path found in {rel}'
