"""Tests for standing remote-actor rebind persistence across crash relaunches and superseded export pruning."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO)]

from natlang_neuralese.serve.sglang_actor import SglangEngine
from scripts.neuralese_data import pop_actor_driver, pop_rl_actor


class _DummyActor(SglangEngine):
    def __init__(self, model_path: str, weights_sha: str) -> None:
        self._sglang_lock = threading.Lock()
        self.sglang_url = 'http://127.0.0.1:19999'
        self.rl_policy_binding = {'checkpoint_sha256': '0' * 64}
        self.sglang_actor_export = {'sha256': '1' * 64}
        self._model_path = model_path
        self._weights_sha = weights_sha

    def _measure_sglang(self, export_dir, version, known=None):
        return {
            'measured': True,
            'model_path': self._model_path,
            'version': version,
            'weights_sha256': self._weights_sha,
        }

    def _native_drain(self):
        return None

    def _native_reopen(self):
        return None

    def _invalidate_weight_caches(self):
        return None

    def route_attestation(self):
        return {'generation': {'measured': True}}


def test_rebind_in_place_persists_state_file_atomically(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    export_dir = tmp_path / 'sglang-hf-v3-abcd'
    export_dir.mkdir()
    (export_dir / 'model.safetensors').write_bytes(b'dummy-weights')
    state_file = tmp_path / 'host' / 'rebound-policy.json'
    monkeypatch.setenv('NATLANG_REBIND_STATE_FILE', str(state_file))

    policy_id = 'a' * 64
    weights_sha = 'b' * 64
    tensor_id = 'c' * 64
    actor = _DummyActor(str(export_dir), weights_sha)
    actor.rebind_in_place(
        policy_id,
        weights_sha256=weights_sha,
        version=3,
        export_dir=str(export_dir),
        tensor_identity=tensor_id,
    )

    assert state_file.is_file()
    saved = json.loads(state_file.read_text(encoding='utf-8'))
    assert saved['policy_id'] == policy_id
    assert saved['version'] == 3
    assert saved['export_dir'] == str(export_dir)
    assert saved['weights_sha256'] == weights_sha
    assert saved['tensor_identity'] == tensor_id


def test_reapply_rebound_policy_restores_latest_weights_on_relaunch(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    export_dir = tmp_path / 'sglang-hf-v4-1234'
    export_dir.mkdir()
    (export_dir / 'model.safetensors').write_bytes(b'weights-v4')
    policy_id = 'd' * 64
    state_file = tmp_path / 'rebound-policy.json'
    state_file.write_text(
        json.dumps({
            'policy_id': policy_id,
            'version': 4,
            'export_dir': str(export_dir),
            'weights_sha256': 'e' * 64,
            'tensor_identity': 'f' * 64,
        }),
        encoding='utf-8',
    )

    calls: list[tuple[str, object]] = []

    def fake_json_request(url, payload=None, timeout=120):
        calls.append((url, payload))
        if url.endswith('/update_weights_from_disk'):
            return {'success': True}
        if url.endswith('/v1/neuralese/info'):
            return {'native_state': {'checkpoint_sha256': policy_id}, 'prompt_rendering': 'full'}
        return {'ok': True}

    monkeypatch.setattr(pop_actor_driver, '_json_request', fake_json_request)

    start_info = {'native_state': {'checkpoint_sha256': '0' * 64}, 'prompt_rendering': 'full'}
    restored = pop_actor_driver.reapply_rebound_policy('127.0.0.1', 18531, 19531, state_file, start_info)
    assert restored is not None
    updated_info, state = restored
    assert updated_info['native_state']['checkpoint_sha256'] == policy_id
    assert state['version'] == 4
    assert [u for u, _ in calls] == [
        'http://127.0.0.1:19531/pause_generation',
        'http://127.0.0.1:19531/update_weights_from_disk',
        'http://127.0.0.1:18531/v1/neuralese/rebind-policy',
        'http://127.0.0.1:18531/v1/neuralese/info',
        'http://127.0.0.1:19531/continue_generation',
    ]


def test_reapply_rebound_policy_does_not_resume_if_rebind_fails_after_swap(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    export_dir = tmp_path / 'sglang-hf-v5-1234'
    export_dir.mkdir()
    (export_dir / 'model.safetensors').write_bytes(b'weights-v5')
    state_file = tmp_path / 'rebound-policy.json'
    state_file.write_text(
        json.dumps({'policy_id': 'a' * 64, 'version': 5, 'export_dir': str(export_dir)}),
        encoding='utf-8',
    )

    calls: list[str] = []

    def fake_json_request(url, payload=None, timeout=120):
        calls.append(url)
        if url.endswith('/update_weights_from_disk'):
            return {'success': True}
        if url.endswith('/v1/neuralese/rebind-policy'):
            raise RuntimeError('rebind rejected')
        return {'ok': True}

    monkeypatch.setattr(pop_actor_driver, '_json_request', fake_json_request)
    start_info = {'native_state': {'checkpoint_sha256': '0' * 64}}
    with pytest.raises(RuntimeError, match='rebind rejected'):
        pop_actor_driver.reapply_rebound_policy('127.0.0.1', 18531, 19531, state_file, start_info)
    assert not any(u.endswith('/continue_generation') for u in calls)


def test_prune_superseded_remote_exports_keeps_current_and_previous(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in (
        'sglang-hf-v1-111111111111',
        'sglang-hf-v2-222222222222',
        'sglang-hf-v3-333333333333',
        'sglang-hf-v4-444444444444',
        'unrelated-dir',
    ):
        (tmp_path / name).mkdir()

    def local_ssh_host(host, command, timeout=120, check=True):
        proc = subprocess.run(command, shell=True, check=check, capture_output=True, text=True)
        return proc.stdout

    monkeypatch.setattr(pop_rl_actor, 'ssh_host', local_ssh_host)

    removed = pop_rl_actor._prune_superseded_remote_exports(
        'remote-worker',
        {'work_root': str(tmp_path)},
        keep_dir=str(tmp_path / 'sglang-hf-v4-444444444444'),
        keep_version=4,
        keep_previous=1,
    )
    assert removed == ['sglang-hf-v1-111111111111', 'sglang-hf-v2-222222222222']
    remaining = sorted(p.name for p in tmp_path.iterdir())
    assert remaining == [
        'sglang-hf-v3-333333333333',
        'sglang-hf-v4-444444444444',
        'unrelated-dir',
    ]
