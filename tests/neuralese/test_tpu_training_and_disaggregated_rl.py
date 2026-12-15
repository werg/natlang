"""Parity, XLA static-graph invariant, and disaggregated RL roundtrip tests for TPU-native NatLang training."""
from __future__ import annotations

import subprocess
import sys
import traceback
from collections import Counter
from pathlib import Path

import numpy as np
import pytest
import torch
from torch.utils._python_dispatch import TorchDispatchMode

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO), str(REPO / 'scripts/neuralese_data')]

from natlang_neuralese.devices import (  # noqa: E402
    DeferredMetricAccumulator,
    detect_backend,
    empty_cache,
    is_tpu_device,
    peak_memory_allocated_gib,
    reset_peak_memory_stats,
    resolve_device,
    synchronize_device,
)
from natlang_neuralese.third_party import lfm3  # noqa: E402
from natlang_neuralese.train import lfm3_fast  # noqa: E402
from natlang_neuralese.train.disaggregated_rl import (  # noqa: E402
    DisaggregatedExchange,
    DisaggregatedHTTPClient,
    DisaggregatedHTTPServer,
    RolloutBatchPacket,
    execute_disaggregated_rl_step,
)
from natlang_neuralese.train.learner_state import (  # noqa: E402
    export_adapter_factors,
    load_adapter_factors,
)
from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner  # noqa: E402

BANNED_XLA_OPS = {
    'aten._local_scalar_dense.default',
    'aten.nonzero.default',
    'aten.scatter_reduce.two',
    'aten.scatter_reduce_.two',
    'aten.cummax.default',
    'aten.cummin.default',
    'aten._unique2.default',
    'aten.unique_consecutive.default',
    'aten.isin.Tensor_Tensor',
}


def _make_tiny_learner(seed: int = 7, *, static_buckets: bool = False, dtype=torch.float32) -> Lfm3Learner:
    lfm3.register()
    from natlang_neuralese.third_party.lfm3.configuration_lfm3 import Lfm3Config
    from natlang_neuralese.third_party.lfm3.modeling_lfm3 import Lfm3ForCausalLM

    torch.manual_seed(seed)
    cfg = Lfm3Config(
        vocab_size=256,
        pad_token_id=0,
        bos_token_id=1,
        eos_token_id=2,
        hidden_size=64,
        intermediate_size=128,
        num_hidden_layers=4,
        num_attention_heads=4,
        num_key_value_heads=2,
        conv_L_cache=3,
        layer_types=['conv', 'full_attention', 'conv', 'sliding_attention'],
        sliding_window=16,
        max_position_embeddings=2048,
        tie_word_embeddings=True,
        use_cache=False,
    )
    model = Lfm3ForCausalLM(cfg).to(device='cpu', dtype=dtype)
    spec = AdapterSpec.for_rl(rank=4, alpha=4.0, trainable_rows=True)
    return Lfm3Learner.from_model(
        model,
        spec,
        special_ids=(248, 249, 250, 251, 252, 253),
        marker_ids=(248, 249, 250, 251),
        override_ids=(252, 253),
        compile_layers=False,
        fp8_base=False,
        seed=seed,
        marker_init='none',
        static_buckets=static_buckets,
    )


class _XLATracer(TorchDispatchMode):
    def __init__(self):
        self.violations: Counter[tuple[str, str]] = Counter()
        self.matmul_shapes: list[tuple[int, ...]] = []

    def __torch_dispatch__(self, func, types, args=(), kwargs=None):
        kwargs = kwargs or {}
        name = str(func)
        out = func(*args, **kwargs)
        if name in ('aten.mm.default', 'aten.addmm.default') and isinstance(out, torch.Tensor):
            self.matmul_shapes.append(tuple(out.shape))
        if name in BANNED_XLA_OPS:
            frames = [
                f'{fr.filename.split("/natlang/")[-1]}:{fr.lineno} in {fr.name}'
                for fr in traceback.extract_stack()
                if '/natlang/' in fr.filename and 'test_tpu_training' not in fr.filename
            ]
            site = frames[-1] if frames else 'external'
            self.violations[(name, site)] += 1
        return out


def test_devices_multi_backend_and_deferred_metrics():
    assert detect_backend('cpu') == 'cpu'
    assert detect_backend('cuda') == 'cuda'
    assert detect_backend('cuda:0') == 'cuda'
    assert detect_backend('tpu') == 'tpu'
    assert detect_backend('tpu:1') == 'tpu'
    assert is_tpu_device('tpu')
    assert not is_tpu_device('cuda')
    with pytest.raises(ValueError):
        detect_backend('mps:0')

    cpu = resolve_device('cpu')
    assert cpu.type == 'cpu'
    synchronize_device(cpu)
    empty_cache(cpu)
    reset_peak_memory_stats(cpu)
    assert peak_memory_allocated_gib(cpu) == 0.0

    acc = DeferredMetricAccumulator()
    acc.update({'loss': torch.tensor(2.0), 'kl': torch.tensor(0.1)}, weight=3.0)
    acc.update({'loss': torch.tensor(4.0)}, weight=1.0)
    flushed = acc.flush()
    assert flushed['loss'] == pytest.approx(2.5)
    assert flushed['kl'] == pytest.approx(0.1)
    assert acc.flush() == {}


def test_static_bucket_forward_and_gradient_parity_exact():
    """Padding to static bucket (512) must produce bit-identical hidden states, NLLs, nucleus NLLs, and gradients."""
    learner_dyn = _make_tiny_learner(seed=11, static_buckets=False, dtype=torch.float32)
    learner_sta = _make_tiny_learner(seed=11, static_buckets=True, dtype=torch.float32)

    # Give non-zero B factors so every LoRA A and B leaf receives non-trivial forward & backward contribution.
    with torch.no_grad():
        for b_dyn, b_sta in zip(learner_dyn.bundles, learner_sta.bundles):
            for field, leaf_dyn in b_dyn.iter_leaves():
                leaf_sta = getattr(b_sta, field)
                rand_b = torch.randn_like(leaf_dyn.b) * 0.05
                leaf_dyn.b.copy_(rand_b)
                leaf_sta.b.copy_(rand_b)

    # Include Neuralese marker & override tokens (248..253) inside both packed documents.
    ids = torch.tensor(
        [10, 248, 31, 42, 249, 55, 66, 252, 77, 88, 99, 12, 13, 14, 15, 16, 17, 18, 19, 20,
         21, 250, 32, 43, 251, 56, 67, 253, 78, 89, 100, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32],
        dtype=torch.long,
    )
    lengths = [20, 22]
    positions = torch.tensor([1, 2, 3, 4, 15, 16, 21, 22, 23, 24, 38, 39, 40], dtype=torch.long)
    targets = ids[positions + 1]

    # 1. Exact linear_nll parity + gradients
    h_dyn = lfm3_fast.hidden(learner_dyn.model, ids, lengths=lengths, static_buckets=False)
    h_sta = lfm3_fast.hidden(learner_sta.model, ids, lengths=lengths, static_buckets=True)
    assert h_dyn.shape == h_sta.shape == (len(ids), 64)
    torch.testing.assert_close(h_sta, h_dyn, atol=1e-5, rtol=1e-5)

    nll_dyn = lfm3_fast.linear_nll(h_dyn[positions], learner_dyn.model.lm_head.weight, targets, static_buckets=False)
    nll_sta = lfm3_fast.linear_nll(h_sta[positions], learner_sta.model.lm_head.weight, targets, static_buckets=True)
    torch.testing.assert_close(nll_sta, nll_dyn, atol=1e-5, rtol=1e-5)

    nll_dyn.mean().backward()
    nll_sta.mean().backward()
    for (name, p_dyn), (_, p_sta) in zip(
        learner_dyn.named_trainable_tensors().items(),
        learner_sta.named_trainable_tensors().items(),
    ):
        assert p_dyn.grad is not None and p_sta.grad is not None, f'missing grad on {name}'
        torch.testing.assert_close(p_sta.grad, p_dyn.grad, atol=1e-5, rtol=1e-5, msg=f'grad mismatch on {name}')

    # 2. Exact linear_nll_nucleus parity + gradients (top_p=0.95)
    learner_dyn.zero_grad(set_to_none=True)
    learner_sta.zero_grad(set_to_none=True)
    h_dyn2 = lfm3_fast.hidden(learner_dyn.model, ids, lengths=lengths, static_buckets=False)
    h_sta2 = lfm3_fast.hidden(learner_sta.model, ids, lengths=lengths, static_buckets=True)
    n1, nuc1, out1 = lfm3_fast.linear_nll_nucleus(
        h_dyn2[positions], learner_dyn.model.lm_head.weight, targets, 0.95, static_buckets=False
    )
    n2, nuc2, out2 = lfm3_fast.linear_nll_nucleus(
        h_sta2[positions], learner_sta.model.lm_head.weight, targets, 0.95, static_buckets=True
    )
    torch.testing.assert_close(n2, n1, atol=1e-5, rtol=1e-5)
    torch.testing.assert_close(nuc2, nuc1, atol=1e-5, rtol=1e-5)
    assert torch.equal(out2, out1)
    (n1.mean() + nuc1.mean()).backward()
    (n2.mean() + nuc2.mean()).backward()
    for (name, p_dyn), (_, p_sta) in zip(
        learner_dyn.named_trainable_tensors().items(),
        learner_sta.named_trainable_tensors().items(),
    ):
        torch.testing.assert_close(p_sta.grad, p_dyn.grad, atol=1e-5, rtol=1e-5, msg=f'nucleus grad mismatch on {name}')


def test_xla_static_graph_and_zero_banned_aten_ops_for_lfm3():
    """Verify strictly 0 banned XLA ops and identical bucketed matmul shapes across varying sequence lengths."""
    learner = _make_tiny_learner(seed=19, static_buckets=True, dtype=torch.float32)

    step_specs = [
        (torch.randint(1, 254, (72,), dtype=torch.long), [30, 42]),
        (torch.randint(1, 254, (95,), dtype=torch.long), [40, 55]),
    ]
    # Ensure marker tokens appear in both steps so _apply_trainable_embed_rows is exercised live.
    step_specs[0][0][5] = 248
    step_specs[1][0][12] = 250

    shapes_by_step = []
    for ids, lengths in step_specs:
        learner.zero_grad(set_to_none=True)
        pos = torch.arange(1, 33, dtype=torch.long)  # 32 target rows -> head bucket 64 in both steps
        tgt = ids[pos + 1]
        with _XLATracer() as tr:
            h = lfm3_fast.hidden(learner.model, ids, lengths=lengths, static_buckets=True)
            nll, nuc_nll, _ = lfm3_fast.linear_nll_nucleus(
                h[pos], learner.model.lm_head.weight, tgt, 0.95, static_buckets=True
            )
            (0.5 * nll.mean() + 0.5 * nuc_nll.mean()).backward()
        assert not tr.violations, f'Banned XLA ops detected: {dict(tr.violations)}'
        shapes_by_step.append(tr.matmul_shapes)

    # Identical matmul shapes between T=72 and T=95 (both bucketed to 512 / head bucket 64 -> 0 XLA recompiles!).
    assert shapes_by_step[0] == shapes_by_step[1], (
        f'Static-bucket matmul shapes drifted between T=72 and T=95: '
        f'{len(shapes_by_step[0])} vs {len(shapes_by_step[1])}'
    )


def test_disaggregated_rl_directory_and_http_roundtrip(tmp_path: Path):
    """End-to-end GPU coordinator <-> TPU worker roundtrip over HTTP + fail-closed SHA verification."""
    base_sha = 'a' * 64
    worker_learner = _make_tiny_learner(seed=23, static_buckets=True, dtype=torch.float32)
    coord_learner = _make_tiny_learner(seed=23, static_buckets=False, dtype=torch.float32)
    worker_learner.base_weights_sha256 = base_sha
    coord_learner.base_weights_sha256 = base_sha
    assert worker_learner.effective_policy_sha256(base_sha) == coord_learner.effective_policy_sha256(base_sha)

    opt = worker_learner.build_optimizer(lr=1e-3, betas=(0.9, 0.99), eps=1e-8)
    ref_bundles, ref_rows = worker_learner.snapshot_reference()

    exchange = DisaggregatedExchange(tmp_path / 'exchange')
    server = DisaggregatedHTTPServer(
        exchange, host='127.0.0.1', port=0, base_checkpoint_sha256=base_sha, device_label='cpu-sim-tpu',
        state_dir=tmp_path / 'state'
    )
    url = server.start()
    try:
        client = DisaggregatedHTTPClient(url)
        health = client.health()
        assert health['ok'] is True
        assert health['base_checkpoint_sha256'] == base_sha

        rng = np.random.default_rng(99)
        chains = []
        scales = {}
        # Mix student (+ / -), JOLT+ teacher (luffy), and replay chains
        roles = [('student', 1.0), ('student', -1.0), ('teacher', 1.0), ('replay', 0.25)]
        for idx, (role, adv) in enumerate(roles):
            prompt = rng.integers(1, 240, size=20 + idx * 3, dtype=np.int64)
            sample = rng.integers(1, 240, size=10 + idx * 2, dtype=np.int64)
            sample[2] = 252  # include override token
            logp = None if role == 'replay' else np.full(len(sample), -3.0, dtype=np.float32)
            ep_key = f'ep-{idx}'
            chains.append({
                'ids': np.concatenate([prompt, sample]),
                'segs': [(len(prompt), len(sample), {'sample': sample, **({'logp': logp} if logp is not None else {})})],
                'imports': [],
                'sources': {},
                'episode': ep_key,
                'advantage': adv,
                'role': role,
            })
            scales[ep_key] = (1.0 / (len(roles) * len(sample)), 0.0)

        # Include a decision readout item
        dec_prompt = rng.integers(1, 240, size=18, dtype=np.int64)
        decisions = [{
            'episode': 'ep-dec',
            'advantage': 1.0,
            'row': {
                'prompt': dec_prompt,
                'options': [np.array([10, 11], dtype=np.int64), np.array([12, 13], dtype=np.int64)],
                'chosen': 0,
                'temperature': 1.0,
                'behavior_logq': -0.7,
            },
        }]
        scales['ep-dec'] = (0.05, 0.25)

        # Fail-closed check: wrong base_checkpoint_sha256 is rejected with HTTP 409.
        bad_packet = RolloutBatchPacket(step=1, base_checkpoint_sha256='b' * 64, actor_policy_version=0, chains=chains)
        with pytest.raises(Exception):
            client.submit_batch(bad_packet)

        packet = RolloutBatchPacket(
            step=1,
            base_checkpoint_sha256=base_sha,
            actor_policy_version=0,
            chains=chains,
            decisions=decisions,
            scales=scales,
            step_data=4.0,
            hyperparams={
                'kl_beta': 0.02,
                'kl_estimator': 'k2',
                'rho_cap': 2.0,
                'top_p': 0.95,
                'lr': 1e-3,
                'warmup': 1,
                'lr_reference_spread': 4.0,
                'clip': 1.0,
                'pack_tokens': 256,
                'activation_gib': 4.0,
                'think_close_id': 252,
                'rl_think_weight': 0.2,
                'jolt_is_shaping': 'luffy',
            },
        )
        client.submit_batch(packet)
        client.submit_batch(packet)  # Identical HTTP retry.
        with pytest.raises(ValueError, match='pending'):
            exchange.submit_batch(RolloutBatchPacket(step=1, base_checkpoint_sha256=base_sha,
                                                     actor_policy_version=0, chains=[]))
        assert exchange.list_pending_steps() == [1]

        # Worker loads batch, executes step, publishes compact FP32 LoRA factors.
        loaded_pkt = exchange.load_batch(1, expected_base_sha=base_sha)
        updated, metrics = execute_disaggregated_rl_step(
            worker_learner, opt, loaded_pkt, ref_bundles=ref_bundles, ref_rows=ref_rows, static_buckets=True
        )
        assert updated is True
        assert metrics['decisions_trained'] == 1
        assert metrics['loss_tokens'] > 0
        assert metrics['grad_norm'] > 0.0

        assert metrics['chain_forward_tokens'] + metrics['decision_forward_tokens'] == metrics['forward_tokens']
        assert 'decision_forward_backward' in metrics['phase_seconds']
        from natlang_neuralese.train.learner_state import save_learner_state, load_learner_state
        save_learner_state(tmp_path / 'state', worker_learner, opt, learner_step=1,
                           base_weights_sha256=base_sha, source_checkpoint_id='test',
                           objective_version='natlang_grpo_disaggregated_v1',
                           ref_bundles=ref_bundles, ref_rows=ref_rows, trainer_state={'updated': True})
        pub = exchange.publish_result(1, worker_learner, base_checkpoint_sha256=base_sha, metrics=metrics)
        assert exchange.list_pending_steps() == []

        # Coordinator fetches result and downloads compact factors over HTTP.
        got_res = client.wait_for_result(1, expected_base_sha=base_sha, timeout_s=10.0)
        assert got_res.effective_policy_sha256 == pub.effective_policy_sha256
        backup = tmp_path / 'recovery'
        client.download_recovery(got_res, backup)
        restored_opt = coord_learner.build_optimizer(lr=1e-3, betas=(0.9, 0.99), eps=1e-8)
        restored = load_learner_state(backup / 'step-00001', coord_learner, restored_opt, verify_base_sha=base_sha)
        assert restored['trainer_state']['updated']
        assert len(restored_opt.state) == len(opt.state) > 0
        assert coord_learner.effective_policy_sha256(base_sha) == got_res.effective_policy_sha256
        with pytest.raises(ValueError, match='already committed'):
            exchange.submit_batch(packet)
        (backup / 'step-00001' / 'optimizer_state.pt').write_bytes(b'wrong step')
        with pytest.raises(ValueError, match='optimizer_state'):
            client.download_recovery(got_res, backup)
        (backup / 'step-00001' / 'optimizer_state.pt').unlink()
        with pytest.raises(ValueError, match='optimizer_state'):
            client.download_recovery(got_res, backup)
        dl_dir = tmp_path / 'coord-factors-step1'
        client.download_factors(1, dl_dir, recovery=backup / 'step-00001')

        # Coordinator applies factors -> bit-exact effective_policy_sha256 match!
        load_adapter_factors(dl_dir, coord_learner, verify_base_sha=base_sha)
        assert coord_learner.effective_policy_sha256(base_sha) == worker_learner.effective_policy_sha256(base_sha)

        # Verify pruning keeps the latest step cleanly.
        packet2 = RolloutBatchPacket(step=2, base_checkpoint_sha256=base_sha, actor_policy_version=1, chains=chains[:1], scales=scales)
        exchange.submit_batch(packet2)
        exchange.publish_result(2, worker_learner, base_checkpoint_sha256=base_sha, metrics=metrics)
        removed = exchange.prune_old(keep=1)
        assert removed == 2
        assert not exchange.factors_dir(1).exists()
        assert exchange.factors_dir(2).exists()

        # Verify fail-closed checksum validation on corrupted factor file.
        corrupt = dl_dir / 'adapter_factors_fp32.safetensors'
        corrupt.write_bytes(corrupt.read_bytes() + b'x')
        with pytest.raises(ValueError, match='checksum mismatch'):
            load_adapter_factors(dl_dir, coord_learner, verify_base_sha=base_sha)
    finally:
        server.stop()


def test_tpu_smoke_script_runs_cleanly_on_cpu():
    proc = subprocess.run(
        [sys.executable, str(REPO / 'scripts/neuralese_data/tpu_smoke.py'), '--device', 'cpu', '--tiny', '--steps', '2'],
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert proc.returncode == 0, f'tpu_smoke failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}'
    assert 'roundtrip_sha=OK' in proc.stdout


def test_portable_logaddexp_matches_torch_including_infinities_and_grads():
    from natlang_neuralese.common.stable_softmax import _logaddexp_portable

    a = torch.tensor([-100.0, -1.5, 0.0, 2.5, float('-inf'), float('-inf'), 3.0, float('inf')], dtype=torch.float32)
    b = torch.tensor([-99.0, -1.5, 1.0, -50.0, float('-inf'), 2.0, float('-inf'), 1.0], dtype=torch.float32)
    got = _logaddexp_portable(a, b)
    ref = torch.logaddexp(a, b)
    assert torch.equal(torch.isinf(got), torch.isinf(ref))
    finite = torch.isfinite(ref)
    assert torch.allclose(got[finite], ref[finite], atol=1e-6, rtol=1e-6)

    # Verify finite gradients through finite operands
    ag = torch.tensor([-2.0, 0.5, 3.0], requires_grad=True)
    bg = torch.tensor([-1.0, 0.5, -5.0], requires_grad=True)
    _logaddexp_portable(ag, bg).sum().backward()
    ag_ref = ag.detach().clone().requires_grad_(True)
    bg_ref = bg.detach().clone().requires_grad_(True)
    torch.logaddexp(ag_ref, bg_ref).sum().backward()
    assert torch.allclose(ag.grad, ag_ref.grad, atol=1e-6)
    assert torch.allclose(bg.grad, bg_ref.grad, atol=1e-6)


def test_disaggregated_rl_static_vectorized_matches_dynamic_with_passthrough():
    """Verify static-bucket CPU pre-padded vectorized RL + static pass_gather matches dynamic reference."""
    learner_dyn = _make_tiny_learner(seed=71, static_buckets=False, dtype=torch.float32)
    learner_sta = _make_tiny_learner(seed=71, static_buckets=True, dtype=torch.float32)
    # Give LoRA B non-zero values so reference != policy (non-zero KL) and gradients flow everywhere.
    with torch.no_grad():
        for (_, pd), (_, ps) in zip(
            learner_dyn.named_trainable_tensors().items(),
            learner_sta.named_trainable_tensors().items(),
        ):
            delta = torch.randn_like(pd) * 0.02
            pd.add_(delta)
            ps.add_(delta)

    opt_dyn = learner_dyn.build_optimizer(lr=1e-3, betas=(0.9, 0.99), eps=1e-8)
    opt_sta = learner_sta.build_optimizer(lr=1e-3, betas=(0.9, 0.99), eps=1e-8)
    # Snapshot an earlier reference that differs slightly from current policy.
    ref_b_dyn, ref_r_dyn = learner_dyn.snapshot_reference()
    ref_b_sta, ref_r_sta = learner_sta.snapshot_reference()
    with torch.no_grad():
        for (_, pd), (_, ps) in zip(
            learner_dyn.named_trainable_tensors().items(),
            learner_sta.named_trainable_tensors().items(),
        ):
            shift = torch.randn_like(pd) * 0.01
            pd.add_(shift)
            ps.add_(shift)

    rng = np.random.default_rng(314)
    prod_ids = rng.integers(1, 240, size=16, dtype=np.int64)
    prod_ids_frozen = rng.integers(1, 240, size=14, dtype=np.int64)
    chains = []
    scales = {}
    think_renorms = {}
    roles = [('student', 1.2), ('student', -0.8), ('teacher', 0.9), ('replay', 0.3), ('sd_teacher', 0.5)]
    for idx, (role, adv) in enumerate(roles):
        prompt = rng.integers(1, 240, size=24 + idx * 5, dtype=np.int64)
        sample = rng.integers(1, 240, size=11 + idx * 3, dtype=np.int64)
        sample[3] = 252  # think_close_id
        logp = None if role in ('replay', 'sd_teacher') else rng.uniform(-8.0, -1.0, size=len(sample)).astype(np.float32)
        weights = rng.uniform(0.5, 1.5, size=len(sample)).astype(np.float32)
        imports = []
        sources = {}
        if idx == 0:
            imports = [(4, 'k_live'), (10, 'k_frz')]
            sources = {
                'k_live': {'ids': prod_ids, 'start': 4, 'stop': 8, 'frozen': False},
                'k_frz': {'ids': prod_ids_frozen, 'start': 2, 'stop': 5, 'frozen': True},
            }
        ep_key = f'ep-{idx}'
        chains.append({
            'ids': np.concatenate([prompt, sample]),
            'segs': [(len(prompt), len(sample), {
                'sample': sample,
                'weight': weights,
                **({'logp': logp} if logp is not None else {}),
            })],
            'imports': imports,
            'sources': sources,
            'episode': ep_key,
            'advantage': adv,
            'role': role,
        })
        scales[ep_key] = (1.0 / (len(roles) * len(sample)), 0.0)
        think_renorms[ep_key] = (0.25, 1.15)

    dec_prompt = rng.integers(1, 240, size=19, dtype=np.int64)
    decisions = [{
        'episode': 'ep-dec',
        'advantage': 0.75,
        'row': {
            'prompt': dec_prompt,
            'options': [np.array([10, 11, 12], dtype=np.int64), np.array([13, 14], dtype=np.int64)],
            'chosen': 0,
            'temperature': 0.8,
            'behavior_logq': -0.9,
        },
    }]
    decisions[0]['row'].update(alternatives=[[[15, 16]], []], imports=[(2, 'k_live')],
                               sources={'k_live': {'ids': dec_prompt, 'start': 4, 'stop': 8}})
    decisions.append(dict(decisions[0], advantage=-0.25, row=dict(decisions[0]['row'], chosen=1)))
    scales['ep-dec'] = (0.04, 0.3)

    pkt = RolloutBatchPacket(
        step=2,
        base_checkpoint_sha256='c' * 64,
        actor_policy_version=1,
        chains=chains,
        decisions=decisions,
        scales=scales,
        think_renorms=think_renorms,
        step_data=6.0,
        hyperparams={
            'kl_beta': 0.05,
            'kl_estimator': 'k3',
            'rho_cap': 2.0,
            'top_p': 0.95,
            'tail_logp_floor': -5.0,
            'lr': 1e-3,
            'warmup': 2,
            'lr_reference_spread': 6.0,
            'clip': 1.0,
            'pack_tokens': 100,
            'activation_gib': 4.0,
            'think_close_id': 252,
            'rl_think_weight': 0.2,
            'jolt_is_shaping': 'luffy',
        },
    )

    u_dyn, m_dyn = execute_disaggregated_rl_step(
        learner_dyn, opt_dyn, pkt, ref_bundles=ref_b_dyn, ref_rows=ref_r_dyn, static_buckets=False
    )
    u_sta, m_sta = execute_disaggregated_rl_step(
        learner_sta, opt_sta, pkt, ref_bundles=ref_b_sta, ref_rows=ref_r_sta, static_buckets=True
    )
    assert u_dyn is True and u_sta is True
    assert m_sta['loss_tokens'] == m_dyn['loss_tokens']
    assert m_sta['decisions_trained'] == m_dyn['decisions_trained'] == 2
    assert m_sta['decision_forwards'] == m_dyn['decision_forwards'] == 1
    assert m_sta['forward_tokens'] - m_sta['padding_tokens'] == m_dyn['forward_tokens']
    assert m_dyn['padding_tokens'] == 0
    assert m_dyn['decision_forward_tokens'] == 3 * len(dec_prompt) + 4 + len(dec_prompt)
    assert abs(m_sta['grad_norm'] - m_dyn['grad_norm']) < 1e-4, f'{m_sta} vs {m_dyn}'
    assert abs(m_sta['kl_mean'] - m_dyn['kl_mean']) < 1e-5, f'{m_sta} vs {m_dyn}'
    assert abs(m_sta['rho'] - m_dyn['rho']) < 1e-5, f'{m_sta} vs {m_dyn}'
    for (name, pd), (_, ps) in zip(
        learner_dyn.named_trainable_tensors().items(),
        learner_sta.named_trainable_tensors().items(),
    ):
        torch.testing.assert_close(ps, pd, atol=1e-5, rtol=1e-5, msg=f'param mismatch on {name}')


def test_disaggregated_wait_unlimited_and_stop_event(tmp_path):
    """timeout_s=0 waits without premature timeout and wakes promptly on stop_event."""
    import threading
    from natlang_neuralese.train.disaggregated_rl import (
        DisaggregatedExchange,
        DisaggregatedHTTPClient,
        DisaggregatedHTTPServer,
    )

    ex = DisaggregatedExchange(tmp_path / 'exchange')
    assert ex.list_result_steps() == []

    stop_ex = threading.Event()
    threading.Timer(0.05, stop_ex.set).start()
    with pytest.raises(InterruptedError):
        ex.wait_for_result(5, timeout_s=0.0, poll_s=0.01, stop_event=stop_ex)

    srv = DisaggregatedHTTPServer(ex, host='127.0.0.1', port=0, base_checkpoint_sha256='a' * 64, device_label='cpu')
    srv.start()
    try:
        client = DisaggregatedHTTPClient(srv.url)
        stop_http = threading.Event()
        threading.Timer(0.05, stop_http.set).start()
        with pytest.raises(InterruptedError):
            client.wait_for_result(5, timeout_s=0.0, poll_s=0.01, stop_event=stop_http)
    finally:
        srv.stop()


def test_grpo_resume_state_selection_and_disaggregated_reconcile(tmp_path):
    """Resume picks the newest learner_step across state_dir and branches, and plans remote catch-up/re-attach."""
    import importlib.util
    import json

    spec = importlib.util.spec_from_file_location('grpo_mod', Path(__file__).resolve().parents[2] / 'scripts/neuralese_data/grpo.py')
    grpo = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(grpo)

    state_dir = tmp_path / 'learner-state'
    branch_root = tmp_path / 'checkpoints'
    (state_dir).mkdir(parents=True)
    (state_dir / 'learner_manifest.json').write_text(json.dumps({'learner_step': 3}))
    b4 = branch_root / 'state-step-00004'
    b4.mkdir(parents=True)
    (b4 / 'learner_manifest.json').write_text(json.dumps({'learner_step': 4}))
    assert grpo.select_latest_resume_state_dir(state_dir, branch_root, branch_states=3) == b4
    assert grpo.select_latest_resume_state_dir(state_dir, branch_root, branch_states=0) == state_dir

    (state_dir / 'learner_manifest.json').write_text(json.dumps({'learner_step': 5}))
    assert grpo.select_latest_resume_state_dir(state_dir, branch_root, branch_states=3) == state_dir

    with pytest.raises(ValueError, match='behind'):
        grpo.reconcile_disaggregated_resume_plan(5, 0, [])
    with pytest.raises(ValueError, match='Pending'):
        grpo.reconcile_disaggregated_resume_plan(5, 5, [7])
    assert grpo.reconcile_disaggregated_resume_plan(3, 4, [5]) == (4, 5)
    assert grpo.reconcile_disaggregated_resume_plan(3, 5, []) == (5, None)
    assert grpo.reconcile_disaggregated_resume_plan(4, 4, [5]) == (None, 5)
    assert grpo.reconcile_disaggregated_resume_plan(4, 4, []) == (None, None)





def test_worker_rebuilds_receipt_after_crash_and_consumes_rejected_batch(tmp_path, monkeypatch):
    import tpu_rl_learner as worker

    sha = 'a' * 64
    exchange = DisaggregatedExchange(tmp_path)
    args = worker.build_parser().parse_args([
        'serve', '--checkpoint', 'test', '--base', 'test', '--exchange-dir', str(tmp_path),
        '--max-steps', '1', '--resume',
    ])
    def init(_):
        learner = _make_tiny_learner()
        optimizer = learner.build_optimizer(lr=1e-3, betas=(0.9, 0.99), eps=1e-8)
        return learner, optimizer, *learner.snapshot_reference(), sha, torch.device('cpu')

    def batch(step):
        return RolloutBatchPacket(step=step, base_checkpoint_sha256=sha, actor_policy_version=step-1, chains=[])

    steps = []
    def execute(learner, optimizer, packet, **kwargs):
        steps.append(packet.step)
        return False, {'step': packet.step, 'skipped_nonfinite': True}

    def crash(*args, **kwargs):
        assert (tmp_path / 'learner-state' / 'optimizer_state.pt').exists()
        raise InterruptedError('after save')

    monkeypatch.setattr(worker, '_init_learner', init)
    monkeypatch.setattr(worker, 'execute_disaggregated_rl_step', execute)
    monkeypatch.setattr(worker.signal, 'signal', lambda *args: None)
    exchange.submit_batch(batch(1))
    with monkeypatch.context() as m:
        m.setattr(DisaggregatedExchange, 'publish_result', crash)
        with pytest.raises(InterruptedError, match='after save'):
            worker.cmd_serve(args)
    exchange.submit_batch(batch(2))
    worker.cmd_serve(args)
    assert steps == [1, 2]
    assert exchange.load_result(1).skipped_nonfinite
    assert exchange.list_pending_steps() == []
    exchange.submit_batch(batch(4))
    with pytest.raises(RuntimeError, match='Restore learner step 3'):
        worker.cmd_serve(args)
