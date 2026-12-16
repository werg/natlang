"""Unit tests for TPU execution profiles, fast TPU Colab bootstrap, keeper TPU tiers, and TPU pipeline builders."""
from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO), str(REPO / 'scripts/neuralese_data')]

from natlang_neuralese.common.execution_profile import (  # noqa: E402
    TPU_V5E_HARDWARE,
    TPU_V6E_HARDWARE,
    bf16_dense_tflops,
    colab_layout,
    is_tpu_hardware,
    resolve_profile,
)
from scripts.colab import bootstrap as colab_bootstrap  # noqa: E402
from scripts.colab import session_keeper  # noqa: E402
import tpu_pipeline  # noqa: E402


def test_tpu_execution_profiles_and_layouts():
    assert is_tpu_hardware(TPU_V6E_HARDWARE)
    assert is_tpu_hardware(TPU_V5E_HARDWARE)
    assert not is_tpu_hardware({'gpu_name': 'NVIDIA A100-SXM4-80GB', 'vram_total_gib': 80.0})

    assert bf16_dense_tflops(TPU_V6E_HARDWARE) == 918.0
    assert bf16_dense_tflops(TPU_V5E_HARDWARE) == 197.0

    lay_v6 = colab_layout(TPU_V6E_HARDWARE)
    assert lay_v6['is_tpu'] is True
    assert lay_v6['can_serve_sglang'] is False
    assert lay_v6['sft_beats_dgx'] is True
    assert lay_v6['learner_alone']['device'] == 'tpu'
    assert lay_v6['learner_alone']['static_buckets'] is True
    assert lay_v6['learner_alone']['pack_tokens'] == 8192

    lay_v5 = colab_layout(TPU_V5E_HARDWARE)
    assert lay_v5['is_tpu'] is True
    assert lay_v5['sft_beats_dgx'] is True
    assert lay_v5['learner_alone']['pack_tokens'] == 8192
    assert lay_v5['learner_alone']['activation_gib'] == 0

    from natlang_neuralese.train.lfm3_learner import is_device_oom
    assert is_device_oom(RuntimeError('RESOURCE_EXHAUSTED: RuntimeProgramAllocationFailure'))
    assert is_device_oom(RuntimeError('failed to prepare compiled mode arguments: a required argument is in a failed state'))

    import torch
    from natlang_neuralese.train import lfm3_fast
    pos = torch.tensor([1, 2, 3], dtype=torch.long)
    tgt = torch.tensor([4, 5, 6], dtype=torch.long)
    w = torch.tensor([1.0, 0.5, 2.0], dtype=torch.float32)
    samp = torch.tensor([True, False, True], dtype=torch.bool)
    extra = torch.ones((3, 4), dtype=torch.float32)
    p_pos, p_tgt, p_w, p_samp, p_extra, orig = lfm3_fast.pad_head_batch(pos, tgt, w, samp, extra_rows=extra)
    assert orig == 3
    assert p_pos.shape == (64,) and p_tgt.shape == (64,)
    assert p_w[:3].tolist() == [1.0, 0.5, 2.0] and float(p_w[3:].abs().sum()) == 0.0
    assert p_samp[:3].tolist() == [True, False, True] and not bool(p_samp[3:].any())
    assert p_extra.shape == (64, 4) and float(p_extra[3:].abs().sum()) == 0.0

    # Verify HeadMask gather path (used on TPU to avoid tt_jit_index_put_) matches indexed path bit-for-bit.
    table = torch.tensor([[0b101], [0b110]], dtype=torch.int32)
    hm = lfm3_fast.HeadMask(rows=[1, 3], table=table, which=[0, 1])
    logits = torch.arange(20, dtype=torch.float32).reshape(5, 4)
    expected = hm.apply(logits.clone(), 0, 5)
    row_idx = hm._row_table_indices(0, 5, torch.device('cpu'))
    allowed_gather = hm._allowed_table_with_open(4, torch.device('cpu')).index_select(0, row_idx)
    actual = logits.masked_fill(~allowed_gather, float('-inf'))
    assert torch.equal(actual, expected)
    assert torch.equal(allowed_gather, hm.allowed_rows(0, 5, 4, torch.device('cpu')))
    assert not is_device_oom(RuntimeError('unrelated runtime error'))

    prof = resolve_profile('tpu')
    assert prof.name == 'colab_tpu'
    assert prof.sglang_max_running == 0
    assert prof.fallback_profile == 'dgx'


def test_colab_bootstrap_tpu_mode_skips_sglang_node_and_mps(tmp_path: Path):
    plan_tpu = colab_bootstrap.build_bootstrap_plan(
        tailscale_authkey='',
        ssh_authorized_key='',
        hostname='colab-tpu',
        root=tmp_path,
        mode='tpu',
    )
    assert plan_tpu['mode'] == 'tpu'
    assert 'install_sglang_fork' not in plan_tpu['steps']
    assert 'install_node' not in plan_tpu['steps']
    assert 'build_ts_host' not in plan_tpu['steps']
    assert 'start_mps' not in plan_tpu['steps']
    assert 'fetch_base_model' in plan_tpu['steps']

    env_txt = colab_bootstrap.env_script(tmp_path / 'natlang', tmp_path / 'venv', None, tmp_path, mode='tpu')
    assert 'NATLANG_STATIC_BUCKETS=1' in env_txt
    assert 'CUDA_MPS_PIPE_DIRECTORY' not in env_txt
    assert 'xgrammar==0.2.7' in colab_bootstrap.TPU_NO_DEPS_REQUIREMENTS
    assert 'apache-tvm-ffi' in colab_bootstrap.TPU_NO_DEPS_REQUIREMENTS

    ready = colab_bootstrap.bootstrap(
        tailscale_authkey='',
        ssh_authorized_key='',
        hostname='colab-tpu',
        root=tmp_path,
        mode='tpu',
        dry_run=True,
    )
    assert ready['ready'] is True
    assert ready['mode'] == 'tpu'
    assert ready['sglang_fork_commit'] is None


def test_session_keeper_tpu_order_and_sibling_isolation(tmp_path: Path):
    order = session_keeper.parse_order('V6E1,V5E1')
    assert order == (('V6E1', 'V6E1', False), ('V5E1', 'V5E1', False))

    calls = []

    def fake_run(cmd, *, timeout=600, env=None, check=False):
        calls.append(cmd)
        if 'sessions' in cmd:
            return 0, (
                '[chunky-tpu-prod] tpu-v5e1-abc | Hardware: V5E1 | Shape: Standard | Variant: TPU\n'
                '[natlang-tpu] tpu-v6e1-xyz | Hardware: V6E1 | Shape: Standard | Variant: TPU\n'
            )
        return 0, ''

    args = type('Args', (), {
        'order': 'V6E1,V5E1',
        'state': str(tmp_path / 'state.json'),
        'alias': 'colab-tpu',
        'session': 'natlang-tpu',
        'siblings': ['chunky-tpu-prod'],
        'actor_root': str(tmp_path),
        'scratch': str(tmp_path / 'scratch'),
        'serve_default': None,
        'tunnel_unit': 'colab-natlang-tpu-tunnel',
        'forward': ['18941:8780'],
        'bootstrap_minutes': 15,
    })()
    keeper = session_keeper.Keeper(args, runner=fake_run)
    assert keeper.is_tpu_order() is True
    assert keeper.actor_dead() is False
    assert keeper.actor_oversized() is False

    got = keeper.request('natlang-tpu', 'V6E1', False, retries=1)
    assert got == 'V6E1'
    new_cmd = next(c for c in calls if 'new' in c)
    assert '--tpu' in new_cmd and 'V6E1' in new_cmd and '--gpu' not in new_cmd

    # Sibling chunky-tpu-prod must NOT block replacement of natlang-tpu.
    obs = session_keeper.Observation(
        sessions=[{'name': 'chunky-tpu-prod', 'endpoint': 'e1', 'hardware': 'V5E1', 'shape': 'Standard', 'variant': 'TPU'}],
        ssh_ok=False,
        now=1000.0,
    )
    decision = session_keeper.decide(obs, {}, session='natlang-tpu', order=order, siblings=('chunky-tpu-prod',))
    assert decision.action == 'replace'
    assert [t[0] for t in decision.tiers] == ['V6E1', 'V5E1']


def test_tpu_pipeline_proactive_rotation_schedule():
    order = ('V6E1', 'V5E1')
    assert tpu_pipeline.rotation_candidate_tiers(order, current_hw='V6E1', uptime_s=18.0 * 3600) == ()
    assert tpu_pipeline.rotation_candidate_tiers(order, current_hw='V6E1', uptime_s=21.8 * 3600) == ('V6E1',)
    assert tpu_pipeline.rotation_candidate_tiers(order, current_hw='V6E1', uptime_s=22.7 * 3600) == ('V6E1', 'V5E1')
    assert tpu_pipeline.rotation_candidate_tiers(order, current_hw='V5E1', uptime_s=21.6 * 3600) == ('V6E1', 'V5E1')
    assert tpu_pipeline.rotation_candidate_tiers(order, current_hw='V5E1', uptime_s=23.0 * 3600, rotate_after_hours=0) == ()


def test_tpu_pipeline_arg_builders_and_ssh_alias(tmp_path: Path):
    cfg_file = tmp_path / 'ssh_config'
    assert tpu_pipeline.ensure_ssh_alias('colab-tpu', 'natlang-tpu', config_path=cfg_file) is True
    assert tpu_pipeline.ensure_ssh_alias('colab-tpu', 'natlang-tpu', config_path=cfg_file) is False
    txt = cfg_file.read_text()
    assert 'Host colab-tpu' in txt
    assert 'ssh --proxy-mode -s natlang-tpu' in txt

    lay = colab_layout(TPU_V6E_HARDWARE)
    sft_args = tpu_pipeline.build_tpu_sft_args(
        chains_remote='/r/chains.pkl',
        checkpoint_remote='/r/ckpt.pt',
        base_remote='/r/base',
        out_dir_remote='/r/out',
        factors_dir_remote='/r/factors',
        layout=lay,
    )
    assert '--device' in sft_args and sft_args[sft_args.index('--device') + 1] == 'tpu'
    assert '--static-buckets' in sft_args
    assert '--factors-only' in sft_args
    assert sft_args[sft_args.index('--pack-tokens') + 1] == '8192'

    rl_args = tpu_pipeline.build_tpu_rl_learner_args(
        exchange_remote='/r/ex',
        state_remote='/r/state',
        checkpoint_remote='/r/ckpt.pt',
        checkpoint_sha256='0' * 64,
        base_remote='/r/base',
        remote_port=8780,
        layout=lay,
    )
    assert '--device' in rl_args and rl_args[rl_args.index('--device') + 1] == 'tpu'
    assert '--compile' in rl_args
    assert '--static-buckets' in rl_args
    assert '127.0.0.1:8780' in rl_args


def test_bootstrap_env_script_exports_tpu_container_vars(tmp_path):
    from scripts.colab import bootstrap

    fake_proc = tmp_path / 'environ'
    fake_proc.write_bytes(
        b'PATH=/usr/bin\0TPU_SKIP_MDS_QUERY=1\0PJRT_DEVICE=TPU\0'
        b'VBAR_CONTROL_SERVICE_URL=172.28.0.1:8353\0SLICE_BUILDER_WORKER_IPS=127.0.0.1\0'
        b'TBE_RUNTIME_ADDR=172.28.0.1:8011\0'
        b'XRT_TPU_CONFIG=localservice;0;localhost:51011\0UNRELATED=foo\0'
    )
    found = bootstrap._tpu_runtime_env(fake_proc)
    assert found['TPU_SKIP_MDS_QUERY'] == '1'
    assert found['PJRT_DEVICE'] == 'TPU'
    assert found['VBAR_CONTROL_SERVICE_URL'] == '172.28.0.1:8353'
    assert found['SLICE_BUILDER_WORKER_IPS'] == '127.0.0.1'
    assert found['TBE_RUNTIME_ADDR'] == '172.28.0.1:8011'
    assert found['XRT_TPU_CONFIG'] == 'localservice;0;localhost:51011'
    assert 'UNRELATED' not in found

    script = bootstrap.env_script(
        tmp_path / 'natlang', tmp_path / 'venv', None, tmp_path, mode='tpu', tpu_env=found
    )
    assert 'export NATLANG_STATIC_BUCKETS=1' in script
    assert 'export TPU_SKIP_MDS_QUERY=1' in script
    assert 'export VBAR_CONTROL_SERVICE_URL=172.28.0.1:8353' in script
    assert 'export SLICE_BUILDER_WORKER_IPS=127.0.0.1' in script
    assert 'export TBE_RUNTIME_ADDR=172.28.0.1:8011' in script
    assert "export XRT_TPU_CONFIG='localservice;0;localhost:51011'" in script
    assert 'CUDA_MPS_PIPE_DIRECTORY' not in script


def test_gather_rows_inverse_matches_index_select_and_handles_padded_zeros():
    import types
    import numpy as np
    import torch
    from natlang_neuralese.train import lfm3_fast

    torch.manual_seed(0)
    T, D = 64, 16
    pos_np = np.array([3, 7, 15, 22, 40, 51], dtype=np.int64)
    pos_t = torch.from_numpy(pos_np)
    tgt_t = torch.arange(len(pos_np), dtype=torch.long)
    w_t = torch.ones(len(pos_np), dtype=torch.float32)

    p_pos, _p_tgt, p_w, _, _, orig_m = lfm3_fast.pad_head_batch(pos_t, tgt_t, w_t, chunk=32)
    assert orig_m == len(pos_np)
    assert int(p_pos.shape[0]) == 32

    inv = lfm3_fast.build_gather_inverse(pos_np, T, padded_len=int(p_pos.shape[0]), orig_len=orig_m)
    assert inv is not None
    assert inv.shape == (T,)

    h1 = torch.randn(T, D, requires_grad=True)
    h2 = h1.detach().clone().requires_grad_(True)
    coeff = torch.randn(int(p_pos.shape[0]), D) * p_w[:, None]

    y1 = lfm3_fast.gather_rows(h1, p_pos, inv)
    y2 = h2.index_select(0, p_pos)
    torch.testing.assert_close(y1, y2)

    (y1 * coeff).sum().backward()
    (y2 * coeff).sum().backward()
    torch.testing.assert_close(h1.grad, h2.grad)

    # Duplicate valid positions return None so callers fall back safely.
    assert lfm3_fast.build_gather_inverse(np.array([2, 2, 5]), T) is None

    # Matmul embed-row splice matches reference index_select in both forward and backward.
    rows1 = torch.randn(5, D, requires_grad=True)
    rows2 = rows1.detach().clone().requires_grad_(True)
    token_ids = torch.tensor([10, 20, 30, 40, 50], dtype=torch.long)
    ids = torch.tensor([1, 20, 3, 50, 20, 9, 10, 7], dtype=torch.long)
    x = torch.randn(len(ids), D)
    out_new = lfm3_fast._apply_trainable_embed_rows(x, ids, types.SimpleNamespace(token_ids=token_ids, rows=rows1))

    matches = ids[:, None] == token_ids[None, :]
    hit = matches.any(dim=-1)
    which = matches.to(torch.int64).argmax(dim=-1)
    out_ref = torch.where(hit[:, None], rows2.index_select(0, which).to(x.dtype), x)
    torch.testing.assert_close(out_new, out_ref)

    grad_out = torch.randn_like(out_new)
    (out_new * grad_out).sum().backward()
    (out_ref * grad_out).sum().backward()
    torch.testing.assert_close(rows1.grad, rows2.grad)


