#!/usr/bin/env python3
"""Verify and benchmark NatLang LFM3 static-bucketed SFT, disaggregated RL, and factor export on CPU/CUDA/TPU.

Examples:
    python scripts/neuralese_data/tpu_smoke.py --device cpu --tiny
    python scripts/neuralese_data/tpu_smoke.py --device tpu --tiny --compile
    python scripts/neuralese_data/tpu_smoke.py --device tpu --checkpoint C --base B --compile
"""
from __future__ import annotations

import argparse
import math
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO), str(HERE)]

from natlang_neuralese.devices import resolve_device, synchronize_device  # noqa: E402
from natlang_neuralese.third_party import lfm3  # noqa: E402
from natlang_neuralese.train import lfm3_fast  # noqa: E402
from natlang_neuralese.train.disaggregated_rl import (  # noqa: E402
    DisaggregatedExchange,
    RolloutBatchPacket,
    execute_disaggregated_rl_step,
)
from natlang_neuralese.train.learner_state import (  # noqa: E402
    export_adapter_factors,
    load_adapter_factors,
)
from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner  # noqa: E402


def build_tiny_lfm3_learner(device: torch.device, *, compile_layers: bool, static_buckets: bool, seed: int = 42):
    """Build a tiny hybrid conv+attention LFM3 model matching real LFM3 topology for fast smoke tests."""
    lfm3.register()
    from natlang_neuralese.third_party.lfm3.configuration_lfm3 import Lfm3Config
    from natlang_neuralese.third_party.lfm3.modeling_lfm3 import Lfm3ForCausalLM

    torch.manual_seed(seed)
    cfg = Lfm3Config(
        vocab_size=256,
        pad_token_id=0,
        bos_token_id=1,
        eos_token_id=2,
        hidden_size=128,
        intermediate_size=256,
        num_hidden_layers=4,
        num_attention_heads=4,
        num_key_value_heads=2,
        conv_L_cache=3,
        layer_types=['conv', 'full_attention', 'conv', 'sliding_attention'],
        sliding_window=32,
        max_position_embeddings=2048,
        tie_word_embeddings=True,
        use_cache=False,
    )
    dtype = torch.bfloat16 if device.type in ('cuda', 'tpu') else torch.float32
    model = Lfm3ForCausalLM(cfg).to(device=device, dtype=dtype)
    spec = AdapterSpec.for_rl(rank=8, alpha=8.0, trainable_rows=True)
    special_ids = (248, 249, 250, 251, 252, 253)
    learner = Lfm3Learner.from_model(
        model,
        spec,
        special_ids=special_ids,
        marker_ids=(248, 249, 250, 251),
        override_ids=(252, 253),
        compile_layers=compile_layers,
        fp8_base=False,
        seed=seed,
        marker_init='none',
        static_buckets=static_buckets,
    )
    return learner


def _synthetic_rl_packet(step: int, vocab_size: int, base_sha: str, seq_lens: tuple[int, ...]) -> RolloutBatchPacket:
    rng = np.random.default_rng(1000 + step)
    chains = []
    scales = {}
    for i, seq_len in enumerate(seq_lens):
        prompt_len = max(16, seq_len // 2)
        sample_len = max(8, seq_len - prompt_len)
        prompt = rng.integers(1, vocab_size - 8, size=prompt_len, dtype=np.int64)
        sample = rng.integers(1, vocab_size - 8, size=sample_len, dtype=np.int64)
        ids = np.concatenate([prompt, sample])
        logp = np.full(sample_len, -2.5, dtype=np.float32)
        ep_key = f'ep-{step}-{i}'
        adv = 1.0 if i % 2 == 0 else -1.0
        chains.append({
            'ids': ids,
            'segs': [(prompt_len, sample_len, {'sample': sample, 'logp': logp})],
            'imports': [],
            'sources': {},
            'episode': ep_key,
            'advantage': adv,
            'role': 'student',
        })
        scales[ep_key] = (1.0 / (len(seq_lens) * sample_len), 0.0)
    return RolloutBatchPacket(
        step=step,
        base_checkpoint_sha256=base_sha,
        actor_policy_version=step - 1,
        chains=chains,
        scales=scales,
        step_data=float(len(seq_lens)),
        hyperparams={
            'kl_beta': 0.02,
            'kl_estimator': 'k2',
            'rho_cap': 2.0,
            'top_p': 0.95,
            'lr': 1e-4,
            'warmup': 2,
            'lr_reference_spread': 4.0,
            'clip': 1.0,
            'pack_tokens': 512,
            'activation_gib': 8.0,
        },
    )


def run_smoke(args: argparse.Namespace) -> None:
    device = resolve_device(args.device)
    use_static = True if args.static_buckets is None else bool(args.static_buckets)
    print(f'[natlang-tpu-smoke] torch={torch.__version__} device={device} compile={args.compile} static_buckets={use_static}')

    if args.checkpoint and args.base:
        from natlang_neuralese.common.hashing import sha256_file_hex_cached
        source_sha = sha256_file_hex_cached(Path(args.checkpoint))
        spec = AdapterSpec.for_rl(rank=32, alpha=32.0, trainable_rows=True)
        dtype = torch.bfloat16 if device.type in ('cuda', 'tpu') else torch.float32
        learner = Lfm3Learner.from_checkpoint(
            args.checkpoint,
            args.base,
            spec,
            device=device,
            dtype=dtype,
            compile_layers=args.compile,
            fp8_base=False,
            static_buckets=use_static,
            base_weights_sha256=source_sha,
        )
    else:
        source_sha = '0' * 64
        learner = build_tiny_lfm3_learner(device, compile_layers=args.compile, static_buckets=use_static)

    vocab_size = int(learner.model.config.vocab_size)
    opt = learner.build_optimizer(lr=1e-4, betas=(0.9, 0.99), eps=1e-8)
    ref_bundles, ref_rows = learner.snapshot_reference()
    print(f'[natlang-tpu-smoke] params={learner.parameter_summary()}')

    # 1. Static-bucketed SFT benchmark across varying sequence lengths in the same bucket.
    sft_times = []
    lengths_cycle = (90, 140, 210, 180, 120)
    for step_idx in range(args.steps):
        seq_len = lengths_cycle[step_idx % len(lengths_cycle)]
        ids = torch.randint(1, vocab_size - 8, (seq_len,), device=device, dtype=torch.long)
        pos = torch.arange(seq_len - 1, device=device, dtype=torch.long)
        tgt = ids[1:]
        synchronize_device(device)
        t0 = time.perf_counter()
        opt.zero_grad(set_to_none=True)
        h = lfm3_fast.hidden(learner.model, ids, static_buckets=use_static)
        nll = lfm3_fast.linear_nll(h[pos], learner.model.lm_head.weight, tgt, static_buckets=use_static)
        loss = nll.mean()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(learner.trainable_parameters(), 1.0)
        opt.step()
        synchronize_device(device)
        dt_ms = (time.perf_counter() - t0) * 1000.0
        sft_times.append(dt_ms)
        if not math.isfinite(float(loss.detach())):
            raise FloatingPointError('Non-finite SFT smoke loss')
    steady_sft = sum(sft_times[1:]) / max(1, len(sft_times[1:])) if len(sft_times) > 1 else sft_times[0]
    print(f'[natlang-tpu-smoke] stage=sft step0={sft_times[0]:.1f}ms steady={steady_sft:.1f}ms')

    # 2. Disaggregated RL GRPO + KL + top-p nucleus step + portable factor exchange roundtrip.
    with tempfile.TemporaryDirectory() as tmp:
        ex = DisaggregatedExchange(Path(tmp) / 'exchange')
        rl_times = []
        for step_idx in range(1, max(2, args.steps) + 1):
            pkt = _synthetic_rl_packet(step_idx, vocab_size, source_sha, (64 + step_idx * 7, 96 + step_idx * 5))
            ex.submit_batch(pkt)
            loaded = ex.load_batch(step_idx, expected_base_sha=source_sha)
            t0 = time.perf_counter()
            updated, metrics = execute_disaggregated_rl_step(
                learner,
                opt,
                loaded,
                ref_bundles=ref_bundles,
                ref_rows=ref_rows,
                static_buckets=use_static,
            )
            rl_times.append((time.perf_counter() - t0) * 1000.0)
            assert updated, f'RL step {step_idx} skipped unexpectedly: {metrics}'
            res = ex.publish_result(step_idx, learner, base_checkpoint_sha256=source_sha, metrics=metrics)
            assert ex.load_result(step_idx, expected_base_sha=source_sha).effective_policy_sha256 == res.effective_policy_sha256

        # Verify portable FP32 factor export -> reload roundtrip.
        fdir = Path(tmp) / 'factors-roundtrip'
        exported = export_adapter_factors(
            learner, fdir, base_checkpoint_sha256=source_sha, learner_step=args.steps
        )
        before_sha = learner.effective_policy_sha256(source_sha)
        # Zero live factors, reload from disk, confirm bit-exact SHA recovery.
        with torch.no_grad():
            for p in learner.trainable_parameters():
                p.zero_()
        assert learner.effective_policy_sha256(source_sha) != before_sha
        load_adapter_factors(fdir, learner, verify_base_sha=source_sha)
        assert learner.effective_policy_sha256(source_sha) == before_sha
        steady_rl = sum(rl_times[1:]) / max(1, len(rl_times[1:])) if len(rl_times) > 1 else rl_times[0]
        print(
            f'[natlang-tpu-smoke] stage=disagg_rl step0={rl_times[0]:.1f}ms steady={steady_rl:.1f}ms '
            f'factors_bytes={exported["adapter_factors_bytes"]} roundtrip_sha=OK'
        )


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--device', default='auto', help='auto, cpu, cuda, or tpu')
    p.add_argument('--tiny', action='store_true', help='run tiny hybrid LFM3 smoke (default when no --checkpoint)')
    p.add_argument('--checkpoint', default=None)
    p.add_argument('--base', default=None)
    p.add_argument('--compile', action='store_true')
    p.add_argument('--static-buckets', action=argparse.BooleanOptionalAction, default=None)
    p.add_argument('--steps', type=int, default=4)
    args = p.parse_args()
    run_smoke(args)


if __name__ == '__main__':
    main()
