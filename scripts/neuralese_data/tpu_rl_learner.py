#!/usr/bin/env python3
"""Standalone TPU / multi-backend RL learner worker for disaggregated NatLang GRPO/GSPO.

Runs strictly the learner half (frozen BF16 LFM3 base + FP32 LoRA factors + FP32 Neuralese rows)
on a native TorchTPU (Colab v5e/v6e), CUDA GPU, or CPU — with ZERO SGLang, Node.js, or actor
dependencies. Consumes lowered rollout batches from a ``DisaggregatedExchange`` directory or HTTP
endpoint, runs static-bucketed gradient updates, saves resumable ``learner_state``, and publishes
compact ~130 MB FP32 LoRA factor bundles back for GPU SGLang actors to merge and hot-rebind.

Examples:
    # Watch a shared/synced exchange directory on Colab TPU v6e:
    tpu_rl_learner.py serve --exchange-dir /tmp/rl-exchange --checkpoint C --base B --device tpu --compile

    # Serve over HTTP (forwarded via SSH ControlMaster to DGX GPU actors):
    tpu_rl_learner.py serve --exchange-dir /tmp/rl-exchange --listen 127.0.0.1:8780 \\
        --checkpoint C --base B --device tpu --compile --resume

    # Execute a single batch file (offline verification / benchmark):
    tpu_rl_learner.py step --batch-file step-000001-batch.pkl.zst --checkpoint C --base B \\
        --out-dir /tmp/step-out --device tpu
"""
from __future__ import annotations

import argparse
import gc
import json
import signal
import sys
import threading
import time
from pathlib import Path

import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO), str(HERE)]

from natlang_neuralese.common.hashing import sha256_file_hex_cached  # noqa: E402
from natlang_neuralese.devices import empty_cache, resolve_device  # noqa: E402
from natlang_neuralese.train.disaggregated_rl import (  # noqa: E402
    DisaggregatedExchange,
    DisaggregatedHTTPServer,
    SharedWeightLearnerActor,
    StandaloneCollectorSupervisor,
    deserialize_batch_bytes,
    execute_disaggregated_rl_step,
    sync_step_to_gcs,
    validate_remote_state,
)
from natlang_neuralese.train.learner_state import (  # noqa: E402
    export_adapter_factors,
    load_learner_state,
    save_learner_state,
)
from natlang_neuralese.train.lfm3_learner import (  # noqa: E402
    DEFAULT_RL_LR,
    AdapterSpec,
    Lfm3Learner,
    OOMRetryPlan,
)


def _init_learner(args: argparse.Namespace):
    device = resolve_device(args.device)
    if device.type == 'cuda':
        from natlang_neuralese.common.cuda_context import ensure_context
        ensure_context()
    source_sha = args.checkpoint_sha256 or sha256_file_hex_cached(Path(args.checkpoint))
    spec = AdapterSpec.for_rl(
        rank=args.lora_rank,
        alpha=args.lora_alpha,
        trainable_rows=not args.no_trainable_rows,
        gate_rank=args.gate_rank,
    )
    dtype = torch.bfloat16 if device.type in ('cuda', 'tpu') or not args.fp32_cpu else torch.float32
    learner = Lfm3Learner.from_checkpoint(
        args.checkpoint,
        args.base,
        spec,
        device=device,
        dtype=dtype,
        compile_layers=bool(args.compile),
        fp8_base=False,
        seed=args.seed,
        base_weights_sha256=source_sha,
        marker_init=args.marker_init,
        static_buckets=args.static_buckets,
    )
    optimizer = learner.build_optimizer(
        lr=args.lr,
        betas=(0.9, 0.99),
        eps=1e-8,
        weight_decay=args.weight_decay,
        row_lr_scale=args.row_lr_scale,
        token_override_lr_scale=args.token_override_lr_scale,
    )
    ref_bundles, ref_rows = learner.snapshot_reference()
    return learner, optimizer, ref_bundles, ref_rows, source_sha, device


def _parse_host_port(spec: str) -> tuple[str, int]:
    host, _, port_s = spec.rpartition(':')
    return (host or '127.0.0.1'), int(port_s)


def _emit_event(log_handle, payload: dict) -> None:
    line = json.dumps(payload)
    print(line, flush=True)
    if log_handle is not None:
        log_handle.write(line + '\n')
        log_handle.flush()


def run_learner_serve_loop(
    *,
    exchange: DisaggregatedExchange,
    learner: Lfm3Learner,
    optimizer: torch.optim.Optimizer,
    ref_bundles: tuple,
    ref_rows,
    source_sha: str,
    state_dir: Path,
    log_path: Path,
    oom_plan: OOMRetryPlan,
    last_step: int = 0,
    checkpoint_id: str = '',
    static_buckets: bool | None = None,
    keep_exchange_steps: int = 3,
    poll_seconds: float = 0.5,
    max_steps: int = 0,
    http_server: DisaggregatedHTTPServer | None = None,
    idle_actor: SharedWeightLearnerActor | None = None,
    idle_grace_s: float = 30.0,
    collector_supervisor: StandaloneCollectorSupervisor | None = None,
    gcs_sync_uri: str | None = None,
    gcs_runner=None,
    wake_event: threading.Event | None = None,
    stop_flag: dict | None = None,
) -> int:
    """Core serve loop shared by CLI and unit tests: preempts idle actor before training,
    activates shared-weight inference after ``idle_grace_s`` with empty queue, and mirrors
    completed steps to GCS when ``gcs_sync_uri`` is configured."""
    wake = wake_event or threading.Event()
    stop = stop_flag if stop_flag is not None else {'stop': False}
    steps_executed = 0
    idle_since: float | None = None
    grace = max(0.0, float(idle_grace_s))

    with log_path.open('a') as log_handle:
        while not stop['stop'] and not exchange.stop_requested():
            pending = [s for s in exchange.list_pending_steps() if s > last_step]
            if not pending:
                if max_steps and steps_executed >= max_steps:
                    break
                if idle_actor is not None:
                    now = time.monotonic()
                    if idle_since is None:
                        idle_since = now
                    if not idle_actor.is_active and (now - idle_since) >= grace:
                        act = idle_actor.activate(
                            step=last_step,
                            effective_policy_sha256=learner.effective_policy_sha256(source_sha),
                        )
                        _emit_event(log_handle, {
                            'event': 'tpu_rl_idle_actor_activated',
                            'step': last_step,
                            'idle_grace_s': grace,
                            **act,
                        })
                    if idle_actor.is_active and collector_supervisor is not None:
                        if collector_supervisor.ensure_running():
                            _emit_event(log_handle, {
                                'event': 'tpu_rl_standalone_collector_started',
                                'step': last_step,
                                **collector_supervisor.status(),
                            })
                wake.wait(timeout=poll_seconds)
                wake.clear()
                continue

            # Strict preemption & HBM safety invariant: training owns 100% of the TPU.
            idle_since = None
            if idle_actor is not None:
                preempt = idle_actor.preempt_for_training()
                if preempt.get('was_active') or preempt.get('cleared_prefix_entries'):
                    _emit_event(log_handle, {
                        'event': 'tpu_rl_idle_actor_preempted',
                        'pending_step': pending[0],
                        **preempt,
                    })
            else:
                gc.collect()
                empty_cache(learner.device)

            step = pending[0]
            if step != last_step + 1:
                raise RuntimeError(f'Restore learner step {step - 1} before processing step {step}.')
            packet = exchange.load_batch(step, expected_base_sha=source_sha)
            updated, metrics = execute_disaggregated_rl_step(
                learner,
                optimizer,
                packet,
                ref_bundles=ref_bundles,
                ref_rows=ref_rows,
                oom_plan=oom_plan,
                static_buckets=static_buckets,
            )
            # The durable state is the commit point. Rebuild a missing receipt on restart.
            save_learner_state(
                state_dir, learner, optimizer=optimizer, learner_step=step,
                source_checkpoint_id=str(checkpoint_id), base_weights_sha256=source_sha,
                objective_version='natlang_grpo_disaggregated_v1',
                trainer_state={'oom_plan': oom_plan.to_dict(), 'metrics': metrics, 'updated': updated},
                ref_bundles=ref_bundles, ref_rows=ref_rows,
            )
            result = exchange.publish_result(
                step, learner, base_checkpoint_sha256=source_sha, metrics=metrics,
                skipped_nonfinite=not updated, source_checkpoint_id=str(checkpoint_id),
            )
            gcs_info = None
            if gcs_sync_uri:
                try:
                    gcs_info = sync_step_to_gcs(
                        gcs_sync_uri,
                        state_dir=state_dir,
                        factors_dir=exchange.factors_dir(step),
                        step=step,
                        effective_policy_sha256=result.effective_policy_sha256,
                        runner=gcs_runner,
                    )
                    _emit_event(log_handle, {'event': 'tpu_rl_gcs_sync', **gcs_info})
                except Exception as exc:
                    gcs_info = {'error': f'{type(exc).__name__}: {exc}'}
                    _emit_event(log_handle, {
                        'event': 'tpu_rl_gcs_sync_error',
                        'step': step,
                        'gcs_sync_uri': gcs_sync_uri,
                        'error': gcs_info['error'],
                    })

            last_step = step
            steps_executed += 1
            if http_server is not None:
                http_server.last_completed_step = last_step
            if keep_exchange_steps > 0:
                exchange.prune_old(keep=keep_exchange_steps)
            record = {
                'event': 'tpu_rl_learner_step',
                'step': step,
                'updated': updated,
                'effective_policy_sha256': result.effective_policy_sha256,
                'adapter_factors_sha256': result.adapter_factors_sha256,
                'metrics': metrics,
                **({'gcs_sync': gcs_info} if gcs_info is not None else {}),
            }
            _emit_event(log_handle, record)
            if max_steps and steps_executed >= max_steps:
                break
    return last_step


def cmd_serve(args: argparse.Namespace) -> None:
    exchange = DisaggregatedExchange(args.exchange_dir)
    state_dir = Path(args.state_dir) if args.state_dir else Path(args.exchange_dir) / 'learner-state'
    log_path = Path(args.exchange_dir) / 'learner.jsonl'

    learner, optimizer, ref_bundles, ref_rows, source_sha, device = _init_learner(args)
    oom_plan = OOMRetryPlan(
        pack_tokens=args.pack_tokens if args.pack_tokens > 0 else 4096,
        activation_gib=float(args.activation_gb),
    )
    last_step = 0
    previous = state_dir.with_name(state_dir.name + '.prev')
    if args.resume and not state_dir.exists() and previous.is_dir():
        validate_remote_state(previous, expected_base=source_sha)
        previous.rename(state_dir)
    if args.resume and (state_dir / 'learner_manifest.json').is_file():
        validate_remote_state(state_dir, expected_base=source_sha)
        restored = load_learner_state(state_dir, learner, optimizer, verify_base_sha=source_sha)
        last_step = int(restored['manifest'].get('learner_step', 0))
        if restored['ref_bundles'] or restored['ref_rows'] is not None:
            ref_bundles, ref_rows = restored['ref_bundles'], restored['ref_rows']
        t_state = restored.get('trainer_state') or {}
        if t_state.get('oom_plan'):
            oom_plan = OOMRetryPlan.from_dict(t_state['oom_plan'])
            if args.pack_tokens > 0:
                oom_plan.pack_tokens = int(args.pack_tokens)
        print(json.dumps({
            'event': 'tpu_rl_learner_resumed',
            'state_dir': str(state_dir),
            'last_step': last_step,
            'device': str(device),
            'effective_policy_sha256': learner.effective_policy_sha256(source_sha),
        }), flush=True)

    committed = max(exchange.list_result_steps(), default=0)
    if committed and committed == last_step:
        result = exchange.load_result(committed, expected_base_sha=source_sha)
        if result.effective_policy_sha256 != restored['manifest']['effective_policy_sha256']:
            raise RuntimeError('Exchange and restored learner refer to different policies. Restore a matching pair.')
    if committed > last_step:
        raise RuntimeError(f'Result {committed} is ahead of learner state {last_step}. Restore the matching state.')
    if last_step and committed < last_step:
        exchange.publish_result(
            last_step, learner, base_checkpoint_sha256=source_sha, metrics=t_state['metrics'],
            skipped_nonfinite=not t_state['updated'], source_checkpoint_id=str(args.checkpoint),
        )

    wake_event = threading.Event()
    idle_actor: SharedWeightLearnerActor | None = None
    collector_sup: StandaloneCollectorSupervisor | None = None
    if args.idle_actor_listen:
        from transformers import AutoTokenizer
        idle_host, idle_port = _parse_host_port(args.idle_actor_listen)
        tokenizer = AutoTokenizer.from_pretrained(args.base, trust_remote_code=False)
        idle_actor = SharedWeightLearnerActor(
            learner,
            tokenizer,
            base_checkpoint_sha256=source_sha,
            host=idle_host,
            port=idle_port,
            store_dir=Path(args.exchange_dir) / 'idle-actor-store',
            prefix_cache_gb=float(args.idle_prefix_cache_gb),
            fixed_capacity_kv=True if device.type == 'tpu' else None,
        )
        idle_url = idle_actor.start()
        print(json.dumps({
            'event': 'tpu_rl_idle_actor_listening',
            'url': idle_url,
            'idle_grace_s': float(args.idle_grace_s),
            'device': str(device),
        }), flush=True)
    if args.idle_standalone_cmd:
        collector_sup = StandaloneCollectorSupervisor(
            args.idle_standalone_cmd,
            log_path=Path(args.exchange_dir) / 'standalone-collector.log',
        )

    def _status_extra() -> dict:
        out = {}
        if idle_actor is not None:
            out['idle_actor'] = idle_actor.status()
        if collector_sup is not None:
            out['standalone_collector'] = collector_sup.status()
        if args.gcs_sync_uri:
            out['gcs_sync_uri'] = args.gcs_sync_uri
        return out

    http_server = None
    if args.listen:
        host, port = _parse_host_port(args.listen)
        http_server = DisaggregatedHTTPServer(
            exchange,
            host=host,
            port=port,
            base_checkpoint_sha256=source_sha,
            device_label=str(device),
            state_dir=state_dir,
            on_batch_submitted=lambda _step: wake_event.set(),
            status_provider=_status_extra,
        )
        http_server.last_completed_step = last_step
        url = http_server.start()
        print(json.dumps({
            'event': 'tpu_rl_learner_listening',
            'url': url,
            'device': str(device),
            'base_checkpoint_sha256': source_sha,
            'parameter_summary': learner.parameter_summary(),
        }), flush=True)
    else:
        print(json.dumps({
            'event': 'tpu_rl_learner_ready',
            'exchange_dir': str(exchange.root),
            'device': str(device),
            'base_checkpoint_sha256': source_sha,
            'parameter_summary': learner.parameter_summary(),
        }), flush=True)

    stop_flag = {'stop': False}

    def _handle_signal(_sig, _frame):
        stop_flag['stop'] = True
        wake_event.set()

    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    try:
        run_learner_serve_loop(
            exchange=exchange,
            learner=learner,
            optimizer=optimizer,
            ref_bundles=ref_bundles,
            ref_rows=ref_rows,
            source_sha=source_sha,
            state_dir=state_dir,
            log_path=log_path,
            oom_plan=oom_plan,
            last_step=last_step,
            checkpoint_id=str(args.checkpoint),
            static_buckets=args.static_buckets,
            keep_exchange_steps=args.keep_exchange_steps,
            poll_seconds=args.poll_seconds,
            max_steps=args.max_steps,
            http_server=http_server,
            idle_actor=idle_actor,
            idle_grace_s=float(args.idle_grace_s),
            collector_supervisor=collector_sup,
            gcs_sync_uri=args.gcs_sync_uri,
            wake_event=wake_event,
            stop_flag=stop_flag,
        )
    finally:
        if collector_sup is not None:
            collector_sup.stop()
        if idle_actor is not None:
            idle_actor.stop()
        if http_server is not None:
            http_server.stop()


def cmd_step(args: argparse.Namespace) -> None:
    learner, optimizer, ref_bundles, ref_rows, source_sha, device = _init_learner(args)
    bpath = Path(args.batch_file)
    codec = 'zstd' if bpath.name.endswith('.zst') else 'gzip' if bpath.name.endswith('.gz') else 'none'
    packet = deserialize_batch_bytes(bpath.read_bytes(), codec)
    updated, metrics = execute_disaggregated_rl_step(
        learner,
        optimizer,
        packet,
        ref_bundles=ref_bundles,
        ref_rows=ref_rows,
        static_buckets=args.static_buckets,
    )
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    fe = export_adapter_factors(
        learner,
        out_dir / f'step-{packet.step:06d}-factors',
        base_checkpoint_sha256=source_sha,
        learner_step=packet.step,
        round_id=f'disaggregated-grpo-step-{packet.step:06d}',
        source_checkpoint_id=str(args.checkpoint),
        objective_version='natlang_grpo_v1',
    )
    print(json.dumps({
        'event': 'tpu_rl_single_step',
        'device': str(device),
        'updated': updated,
        'metrics': metrics,
        'factors': fe,
    }), flush=True)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='command', required=True)
    for name in ('serve', 'step'):
        sp = sub.add_parser(name)
        sp.add_argument('--checkpoint', required=True)
        sp.add_argument('--checkpoint-sha256', default=None)
        sp.add_argument('--base', required=True)
        sp.add_argument('--device', default='auto', help='tpu, cuda, cpu, or auto (default)')
        sp.add_argument('--compile', action=argparse.BooleanOptionalAction, default=True)
        sp.add_argument('--static-buckets', action=argparse.BooleanOptionalAction, default=None)
        sp.add_argument('--fp32-cpu', action='store_true', help='keep FP32 weights on CPU smokes')
        sp.add_argument('--lora-rank', type=int, default=32)
        sp.add_argument('--lora-alpha', type=float, default=None)
        sp.add_argument('--gate-rank', type=int, default=None)
        sp.add_argument('--no-trainable-rows', action='store_true')
        sp.add_argument('--marker-init', choices=('text-v1', 'none'), default='text-v1')
        sp.add_argument('--lr', type=float, default=DEFAULT_RL_LR)
        sp.add_argument('--weight-decay', type=float, default=0.0)
        sp.add_argument('--row-lr-scale', type=float, default=10.0)
        sp.add_argument('--token-override-lr-scale', type=float, default=0.25)
        sp.add_argument('--seed', type=int, default=20261112)
        sp.add_argument('--pack-tokens', type=int, default=4096)
        sp.add_argument('--activation-gb', type=float, default=22.0)

    s = sub.choices['serve']
    s.add_argument('--exchange-dir', required=True)
    s.add_argument('--listen', default=None, help='optional HOST:PORT to expose HTTP transport bridge')
    s.add_argument('--idle-actor-listen', default=None,
                   help='optional HOST:PORT to expose shared-weight idle OpenAI/NatLang inference actor')
    s.add_argument('--idle-grace-s', type=float, default=30.0,
                   help='seconds pending_steps must stay empty before activating the idle inference actor')
    s.add_argument('--idle-standalone-cmd', default=None,
                   help='optional local rollout collector command launched while the idle actor is active')
    s.add_argument('--idle-prefix-cache-gb', type=float, default=0.0,
                   help='optional prefix-cache budget in GiB for the idle actor (default 0.0 for HBM safety)')
    s.add_argument('--gcs-sync-uri', default=None,
                   help='optional gs://bucket/prefix URI to mirror learner-state and latest factors after each step')
    s.add_argument('--state-dir', default=None)
    s.add_argument('--resume', action='store_true')
    s.add_argument('--state-every', type=int, choices=[1], default=1)
    s.add_argument('--keep-exchange-steps', type=int, default=3)
    s.add_argument('--poll-seconds', type=float, default=0.5)
    s.add_argument('--max-steps', type=int, default=0)

    st = sub.choices['step']
    st.add_argument('--batch-file', required=True)
    st.add_argument('--out-dir', required=True)
    return p


def main() -> None:
    args = build_parser().parse_args()
    if args.command == 'serve':
        cmd_serve(args)
    else:
        cmd_step(args)


if __name__ == '__main__':
    main()
