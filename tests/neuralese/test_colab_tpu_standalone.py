"""Tests for autonomous Colab TPU standalone launcher and pure-Python busy-kernel keepalive generator."""
from __future__ import annotations

import ast
import json
import sys
import tarfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'scripts/colab'), str(REPO / 'training/neuralese'), str(REPO)]

import natlang_tpu_standalone as S  # noqa: E402


def _sample_cfg() -> S.StandaloneConfig:
    return S.StandaloneConfig(
        host='natlang-tpu',
        remote_root='/content/natlang-work',
        checkpoint='/content/natlang-work/checkpoints/wave20-start.pt',
        base='/content/natlang-work/base-lfm3',
        gcs_sync_uri='gs://natlang-tpu-ckpts/wave20-standalone',
        pools=('/data/pools/wave20-core.jsonl', '/content/natlang-work/standalone-rl/pools/wave20-extra.jsonl'),
        slots=6,
        idle_grace_s=15.0,
        heartbeat_s=45.0,
    )


def test_learner_and_collector_command_wiring():
    cfg = _sample_cfg()
    collector = S.build_collector_command(cfg)
    assert 'grpo.py' in collector[1]
    assert '--slots' in collector and collector[collector.index('--slots') + 1] == '6'
    assert '--actor' in collector and collector[collector.index('--actor') + 1] == 'http://127.0.0.1:8781'
    assert '--disaggregated-url' in collector and collector[collector.index('--disaggregated-url') + 1] == 'http://127.0.0.1:8780'
    assert '--max-sequence-tokens' in collector and collector[collector.index('--max-sequence-tokens') + 1] == '32768'
    assert '--sd-max-own-tokens' in collector and collector[collector.index('--sd-max-own-tokens') + 1] == '32768'
    assert '--lora-rank' in collector and collector[collector.index('--lora-rank') + 1] == '32'
    assert '--unpinned' in collector
    assert '--skip-base-held' in collector
    assert '--behaviour-probe' in collector and collector[collector.index('--behaviour-probe') + 1] == '-'
    assert '--no-actor-sync' in collector
    assert '--no-actor-release' in collector
    assert '--no-publication-sentinel' in collector
    pools = [collector[i + 1] for i, tok in enumerate(collector) if tok == '--pool']
    assert pools == [
        '/content/natlang-work/standalone-rl/pools/wave20-core.jsonl',
        '/content/natlang-work/standalone-rl/pools/wave20-extra.jsonl',
    ]

    learner = S.build_learner_command(cfg, include_standalone_cmd=True)
    assert 'tpu_rl_learner.py' in learner[1]
    assert '--listen' in learner and learner[learner.index('--listen') + 1] == '127.0.0.1:8780'
    assert '--idle-actor-listen' in learner and learner[learner.index('--idle-actor-listen') + 1] == '127.0.0.1:8781'
    assert '--gcs-sync-uri' in learner and learner[learner.index('--gcs-sync-uri') + 1] == 'gs://natlang-tpu-ckpts/wave20-standalone'
    assert '--device' in learner and learner[learner.index('--device') + 1] == 'tpu'
    assert '--compile' in learner and '--static-buckets' in learner
    assert '--idle-standalone-cmd' in learner
    standalone_cmd = learner[learner.index('--idle-standalone-cmd') + 1]
    assert 'grpo.py' in standalone_cmd
    assert '--slots 6' in standalone_cmd
    assert 'http://127.0.0.1:8781' in standalone_cmd
    assert 'http://127.0.0.1:8780' in standalone_cmd

    script = S.build_launch_script(cfg)
    assert script.startswith('#!/usr/bin/env bash\n')
    assert 'source /content/natlang-work/natlang-env.sh' in script
    assert 'tpu_rl_learner.py' in script


def test_busy_kernel_keepalive_cell_is_pure_stdlib_with_zero_torch_imports():
    """Generated Colab Jupyter keepalive cell must parse cleanly and NEVER import torch."""
    cfg = _sample_cfg()
    cell = S.generate_busy_kernel_keepalive_cell(cfg)
    tree = ast.parse(cell)

    imported_roots: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported_roots.add(alias.name.split('.')[0])
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                imported_roots.add(node.module.split('.')[0])
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id == '__import__':
                raise AssertionError('keepalive cell must not use dynamic __import__')
            if isinstance(node.func, ast.Attribute) and node.func.attr == 'import_module':
                raise AssertionError('keepalive cell must not use importlib.import_module')

    assert 'torch' not in imported_roots
    assert 'torch_xla' not in imported_roots
    assert 'jax' not in imported_roots
    # Strictly stdlib modules only so the Colab kernel stays completely isolated from PJRT/libtpu.
    non_stdlib = imported_roots - set(sys.stdlib_module_names)
    assert not non_stdlib, f'keepalive cell imported non-stdlib modules: {non_stdlib}'

    # Functional checks on generated keepalive supervisor logic.
    assert 'colab_standalone_heartbeat' in cell
    assert 'http://127.0.0.1:8780' in cell
    assert 'http://127.0.0.1:8781' in cell
    assert 'gs://natlang-tpu-ckpts/wave20-standalone' in cell
    assert '_probe_gcs_receipt' in cell
    assert 'colab_standalone_learner_restarting' in cell


def test_minimal_bundle_includes_ts_host_dist_and_pools_and_excludes_caches(tmp_path: Path):
    fake_repo = tmp_path / 'repo'
    (fake_repo / 'scripts/neuralese_data').mkdir(parents=True)
    (fake_repo / 'scripts/neuralese_data/tpu_rl_learner.py').write_text('# learner\n')
    (fake_repo / 'scripts/neuralese_data/__pycache__').mkdir()
    (fake_repo / 'scripts/neuralese_data/__pycache__/junk.pyc').write_bytes(b'pyc')
    (fake_repo / 'ts-host/dist').mkdir(parents=True)
    (fake_repo / 'ts-host/dist/cli.js').write_text('// compiled runtime\n')
    (fake_repo / 'ts-host/package.json').write_text('{"name":"ts-host"}\n')
    (fake_repo / 'training/neuralese/natlang_neuralese').mkdir(parents=True)
    (fake_repo / 'training/neuralese/natlang_neuralese/__init__.py').write_text('')

    pool_file = tmp_path / 'wave20-selected.jsonl'
    pool_file.write_text('{"id":"t1"}\n')
    out_tar = tmp_path / 'out' / 'bundle.tar.gz'

    info = S.create_minimal_bundle(fake_repo, pools=[pool_file], out_path=out_tar)
    assert out_tar.is_file() and info['size_bytes'] > 0
    with tarfile.open(out_tar, 'r:gz') as tar:
        names = set(tar.getnames())
    assert 'natlang/ts-host/dist/cli.js' in names
    assert 'natlang/scripts/neuralese_data/tpu_rl_learner.py' in names
    assert 'standalone-rl/pools/wave20-selected.jsonl' in names
    assert not any('__pycache__' in n or n.endswith('.pyc') for n in names)


def test_cli_dry_run_and_keepalive_output(tmp_path: Path, capsys):
    rc = S.main([
        '--host', 'natlang-tpu',
        '--gcs-sync-uri', 'gs://bucket/run1',
        '--pool', '/tmp/wave20.jsonl',
        '--dry-run',
    ])
    assert rc == 0
    plan = json.loads(capsys.readouterr().out)
    assert plan['dry_run'] is True
    assert plan['host'] == 'natlang-tpu'
    assert plan['idle_actor_url'] == 'http://127.0.0.1:8781'
    assert plan['learner_url'] == 'http://127.0.0.1:8780'
    assert plan['gcs_sync_uri'] == 'gs://bucket/run1'

    out_cell = tmp_path / 'keepalive_cell.py'
    rc2 = S.main([
        '--busy-kernel-keepalive',
        '--gcs-sync-uri', 'gs://bucket/run1',
        '--output', str(out_cell),
    ])
    assert rc2 == 0
    cell_text = out_cell.read_text()
    assert 'import torch' not in cell_text
    ast.parse(cell_text)


def test_gcs_project_resolution_from_adc_json(tmp_path: Path, monkeypatch):
    from natlang_neuralese.train import disaggregated_rl as drl

    for key in ('GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'CLOUDSDK_CORE_PROJECT', 'GOOGLE_APPLICATION_CREDENTIALS'):
        monkeypatch.delenv(key, raising=False)
    adc = tmp_path / 'adc.json'
    adc.write_text(json.dumps({'type': 'authorized_user', 'quota_project_id': 'demo-proj-123'}))
    monkeypatch.setenv('GOOGLE_APPLICATION_CREDENTIALS', str(adc))
    assert drl._resolve_gcs_project() == 'demo-proj-123'
    monkeypatch.setenv('GOOGLE_CLOUD_PROJECT', 'override-proj-456')
    assert drl._resolve_gcs_project() == 'override-proj-456'


def test_duplicate_pool_basenames_disambiguated_in_paths_and_bundle(tmp_path: Path):
    import tarfile

    p1 = tmp_path / 'pool_a' / 'cases.jsonl'
    p2 = tmp_path / 'pool_b' / 'cases.jsonl'
    p1.parent.mkdir()
    p2.parent.mkdir()
    p1.write_text('{"id":"a"}\n')
    p2.write_text('{"id":"b"}\n')
    cfg = S.StandaloneConfig(pools=(str(p1), str(p2)))
    rpaths = S.remote_pool_paths(cfg)
    assert len(set(rpaths)) == 2
    assert rpaths == [
        '/content/natlang-work/standalone-rl/pools/00-cases.jsonl',
        '/content/natlang-work/standalone-rl/pools/01-cases.jsonl',
    ]
    bundle = tmp_path / 'b.tar.gz'
    S.create_minimal_bundle(tmp_path, pools=(p1, p2), out_path=bundle, include_paths=())
    with tarfile.open(bundle, 'r:gz') as tf:
        names = set(tf.getnames())
    assert 'standalone-rl/pools/00-cases.jsonl' in names
    assert 'standalone-rl/pools/01-cases.jsonl' in names
