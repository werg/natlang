#!/usr/bin/env python3
"""Autonomous Colab TPU standalone RL launcher and busy-kernel keepalive generator.

Packages the minimal NatLang checkout + ``ts-host/dist`` + selected Wave-20 task pools onto a
Colab TPU VM (default ``natlang-tpu``), wires ``tpu_rl_learner.py serve`` with shared-weight idle
inference (``--idle-actor-listen 127.0.0.1:8781``) and GCS checkpoint mirroring (``--gcs-sync-uri``),
auto-wires a bounded local ``grpo.py`` collector (default ``--slots 6``) talking to the TPU's own
idle actor and learner HTTP bridge, and generates a pure-Python Colab Jupyter keepalive cell
(strictly ZERO ``torch`` imports in the Jupyter kernel!) so Colab keeps the TPU VM alive
autonomously while DGX & Pop are shut down.

Examples:
    # Print a pure-Python busy-kernel keepalive cell for Colab:
    scripts/colab/natlang_tpu_standalone.py --busy-kernel-keepalive \\
        --checkpoint /content/natlang-work/ckpt.pt \\
        --base /content/natlang-work/base-lfm3 \\
        --gcs-sync-uri gs://natlang-checkpoints/tpu-standalone-run1 \\
        --pool /content/natlang-work/pools/wave20-core.jsonl

    # Dry-run deployment plan (bundle + remote launch script) for natlang-tpu:
    scripts/colab/natlang_tpu_standalone.py --host natlang-tpu \\
        --checkpoint /content/natlang-work/ckpt.pt \\
        --base /content/natlang-work/base-lfm3 \\
        --gcs-sync-uri gs://natlang-checkpoints/tpu-standalone-run1 \\
        --pool /path/to/wave20-cases.jsonl --dry-run
"""
from __future__ import annotations

import argparse
import json
import os
import shlex
import subprocess
import sys
import tarfile
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Sequence

REPO = Path(__file__).resolve().parents[2]

DEFAULT_HOST = 'natlang-tpu'
DEFAULT_REMOTE_ROOT = '/content/natlang-work'
DEFAULT_LEARNER_LISTEN = '127.0.0.1:8780'
DEFAULT_IDLE_ACTOR_LISTEN = '127.0.0.1:8781'
DEFAULT_SLOTS = 6
DEFAULT_IDLE_GRACE_S = 15.0
DEFAULT_HEARTBEAT_S = 60.0

# Minimal repository paths required on a Colab TPU VM for standalone RL (learner + local collector + ts-host).
MINIMAL_REPO_PATHS: tuple[str, ...] = (
    'scripts/neuralese_data',
    'scripts/colab',
    'training/neuralese/natlang_neuralese',
    'ts-host/dist',
    'ts-host/package.json',
    'ts-host/package-lock.json',
    'spec',
    'skills',
)


@dataclass(frozen=True)
class StandaloneConfig:
    """Configuration for a self-contained Colab TPU standalone RL run."""

    host: str = DEFAULT_HOST
    remote_root: str = DEFAULT_REMOTE_ROOT
    checkpoint: str = '/content/natlang-work/checkpoints/start.pt'
    checkpoint_sha256: str | None = None
    base: str = '/content/natlang-work/base-lfm3'
    exchange_dir: str | None = None
    state_dir: str | None = None
    work_dir: str | None = None
    learner_listen: str = DEFAULT_LEARNER_LISTEN
    idle_actor_listen: str = DEFAULT_IDLE_ACTOR_LISTEN
    idle_grace_s: float = DEFAULT_IDLE_GRACE_S
    gcs_sync_uri: str | None = None
    pools: tuple[str, ...] = ()
    slots: int = DEFAULT_SLOTS
    group_size: int = 8
    min_groups: int = 12
    max_groups: int = 24
    pack_tokens: int = 4096
    activation_gb: float = 22.0
    lora_rank: int = 32
    lr: float = 1e-4
    max_sequence_tokens: int = 32768
    sd_max_own_tokens: int = 32768
    heartbeat_s: float = DEFAULT_HEARTBEAT_S
    extra_learner_args: tuple[str, ...] = field(default_factory=tuple)
    extra_collector_args: tuple[str, ...] = field(default_factory=tuple)

    @property
    def resolved_repo_dir(self) -> str:
        return f'{self.remote_root.rstrip("/")}/natlang'

    @property
    def resolved_exchange_dir(self) -> str:
        return self.exchange_dir or f'{self.remote_root.rstrip("/")}/standalone-rl/exchange'

    @property
    def resolved_work_dir(self) -> str:
        return self.work_dir or f'{self.remote_root.rstrip("/")}/standalone-rl/grpo-work'

    @property
    def resolved_pools_dir(self) -> str:
        return f'{self.remote_root.rstrip("/")}/standalone-rl/pools'

    @property
    def learner_url(self) -> str:
        return f'http://{self.learner_listen}'

    @property
    def idle_actor_url(self) -> str:
        return f'http://{self.idle_actor_listen}'


def _pool_archive_names(pools: Sequence[str | Path]) -> list[str]:
    """Return collision-free basenames for staged pool files (preserves exact basename when unique)."""
    raw_names = [Path(p).name for p in pools]
    counts: dict[str, int] = {}
    for name in raw_names:
        counts[name] = counts.get(name, 0) + 1
    out: list[str] = []
    for idx, name in enumerate(raw_names):
        if counts[name] > 1:
            out.append(f'{idx:02d}-{name}')
        else:
            out.append(name)
    return out


def remote_pool_paths(cfg: StandaloneConfig) -> list[str]:
    """Map local or remote pool paths into their remote VM paths under ``resolved_pools_dir``."""
    remote_prefix = cfg.remote_root.rstrip('/') + '/'
    local_indices = [i for i, raw in enumerate(cfg.pools) if not raw.startswith(remote_prefix)]
    local_names = _pool_archive_names([cfg.pools[i] for i in local_indices])
    local_name_by_idx = dict(zip(local_indices, local_names))
    out: list[str] = []
    for idx, raw in enumerate(cfg.pools):
        if raw.startswith(remote_prefix):
            out.append(raw)
        else:
            out.append(f'{cfg.resolved_pools_dir}/{local_name_by_idx[idx]}')
    return out


def build_collector_command(cfg: StandaloneConfig) -> list[str]:
    """Build the bounded local ``grpo.py`` collector command targeting the TPU's idle actor & learner bridge."""
    repo = cfg.resolved_repo_dir
    python_bin = f'{repo}/.venv-neuralese/bin/python'
    cmd = [
        python_bin,
        f'{repo}/scripts/neuralese_data/grpo.py',
        'train',
        '--work', cfg.resolved_work_dir,
        '--checkpoint', cfg.checkpoint,
        '--base', cfg.base,
        '--actor', cfg.idle_actor_url,
        '--actor-export', cfg.base,
        '--disaggregated-url', cfg.learner_url,
        '--slots', str(int(cfg.slots)),
        '--group', str(int(cfg.group_size)),
        '--min-groups', str(int(cfg.min_groups)),
        '--max-groups', str(int(cfg.max_groups)),
        '--max-sequence-tokens', str(int(cfg.max_sequence_tokens)),
        '--sd-max-own-tokens', str(int(cfg.sd_max_own_tokens)),
        '--lora-rank', str(int(cfg.lora_rank)),
        '--lr', str(float(cfg.lr)),
        '--unpinned',
        '--skip-base-held',
        '--held-every-hours', '999',
        '--behaviour-probe', '-',
        '--no-actor-sync',
        '--no-actor-release',
        '--no-publication-sentinel',
        '--resume',
    ]
    for pool in remote_pool_paths(cfg):
        cmd.extend(['--pool', pool])
    cmd.extend(cfg.extra_collector_args)
    return cmd


def build_learner_command(cfg: StandaloneConfig, *, include_standalone_cmd: bool = True) -> list[str]:
    """Build the ``tpu_rl_learner.py serve`` command with idle inference, GCS sync, and optional collector."""
    repo = cfg.resolved_repo_dir
    python_bin = f'{repo}/.venv-neuralese/bin/python'
    cmd = [
        python_bin,
        f'{repo}/scripts/neuralese_data/tpu_rl_learner.py',
        'serve',
        '--checkpoint', cfg.checkpoint,
        '--base', cfg.base,
        '--exchange-dir', cfg.resolved_exchange_dir,
        '--listen', cfg.learner_listen,
        '--idle-actor-listen', cfg.idle_actor_listen,
        '--idle-grace-s', str(float(cfg.idle_grace_s)),
        '--device', 'tpu',
        '--compile',
        '--static-buckets',
        '--pack-tokens', str(int(cfg.pack_tokens)),
        '--activation-gb', str(float(cfg.activation_gb)),
        '--lora-rank', str(int(cfg.lora_rank)),
        '--lr', str(float(cfg.lr)),
        '--resume',
    ]
    if cfg.checkpoint_sha256:
        cmd.extend(['--checkpoint-sha256', cfg.checkpoint_sha256])
    if cfg.state_dir:
        cmd.extend(['--state-dir', cfg.state_dir])
    if cfg.gcs_sync_uri:
        cmd.extend(['--gcs-sync-uri', cfg.gcs_sync_uri])
    if include_standalone_cmd:
        collector_sh = (
            f'source {shlex.quote(cfg.remote_root.rstrip("/") + "/natlang-env.sh")} '
            '&& unset PJRT_DEVICE TPU_NAME COLAB_TPU_ADDR TPU_ACCELERATOR_TYPE XRT_TPU_CONFIG '
            f'&& {shlex.join(build_collector_command(cfg))}'
        )
        cmd.extend(['--idle-standalone-cmd', collector_sh])
    cmd.extend(cfg.extra_learner_args)
    return cmd


def build_launch_script(cfg: StandaloneConfig) -> str:
    """Generate the VM shell script that starts ``tpu_rl_learner.py serve`` under ``natlang-env.sh``."""
    env_file = f'{cfg.remote_root.rstrip("/")}/natlang-env.sh'
    learner_cmd = shlex.join(build_learner_command(cfg, include_standalone_cmd=True))
    mkdir_dirs = [cfg.resolved_exchange_dir, cfg.resolved_work_dir]
    if cfg.state_dir:
        mkdir_dirs.append(cfg.state_dir)
    mkdir_args = ' '.join(shlex.quote(d) for d in mkdir_dirs)
    return (
        '#!/usr/bin/env bash\n'
        'set -euo pipefail\n'
        f'source {shlex.quote(env_file)}\n'
        f'mkdir -p {mkdir_args}\n'
        f'exec {learner_cmd}\n'
    )


def generate_busy_kernel_keepalive_cell(cfg: StandaloneConfig) -> str:
    """Generate a pure-Python Colab Jupyter keepalive cell (ZERO ``torch`` imports!).

    The generated cell runs in the Colab notebook kernel to keep the VM active autonomously while
    DGX & Pop are powered off. It spawns/monitors the TPU learner subprocess (which itself hosts
    the preemptible shared-weight idle actor and local ``grpo.py`` collector), restarts it if it
    dies, checks learner & idle-actor ``/health`` endpoints plus GCS sync receipts, and emits
    periodic heartbeats to stdout.
    """
    env_file = f'{cfg.remote_root.rstrip("/")}/natlang-env.sh'
    launch_script = f'{cfg.remote_root.rstrip("/")}/standalone-rl/run-standalone-tpu.sh'
    learner_log = f'{cfg.resolved_exchange_dir}/learner.jsonl'
    supervisor_log = f'{cfg.resolved_exchange_dir}/learner-stdout.log'
    collector_log = f'{cfg.resolved_exchange_dir}/standalone-collector.log'
    learner_cmd_str = shlex.join(build_learner_command(cfg, include_standalone_cmd=True))

    # NOTE: Strictly pure Python stdlib ONLY. Never import torch in a Colab Jupyter kernel!
    return f'''# NatLang Autonomous Colab TPU Standalone RL Supervisor (Busy-Kernel Keepalive)
# Pure Python stdlib ONLY — keep accelerator/PJRT runtimes isolated inside child
# subprocesses so crashes or restarts never wedge the Colab kernel.
import json
import os
import shlex
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

REMOTE_ROOT = Path({cfg.remote_root!r})
ENV_FILE = Path({env_file!r})
LAUNCH_SCRIPT = Path({launch_script!r})
EXCHANGE_DIR = Path({cfg.resolved_exchange_dir!r})
WORK_DIR = Path({cfg.resolved_work_dir!r})
LEARNER_LOG = Path({learner_log!r})
STDOUT_LOG = Path({supervisor_log!r})
COLLECTOR_LOG = Path({collector_log!r})
LEARNER_URL = {cfg.learner_url!r}
IDLE_ACTOR_URL = {cfg.idle_actor_url!r}
GCS_SYNC_URI = {cfg.gcs_sync_uri!r}
HEARTBEAT_SECONDS = {float(cfg.heartbeat_s)!r}
RESTART_BACKOFF_SECONDS = 15.0
LEARNER_SHELL_CMD = (
    f"source {{shlex.quote(str(ENV_FILE))}} && "
    + {learner_cmd_str!r}
)


def _probe_json(url, timeout=5.0):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {{"error": f"{{type(exc).__name__}}: {{exc}}"}}


def _last_jsonl_event(path, event_name):
    if not path.is_file():
        return None
    try:
        lines = path.read_text(errors="ignore").splitlines()
    except OSError:
        return None
    for line in reversed(lines[-200:]):
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if rec.get("event") == event_name:
            return rec
    return None


def _probe_gcs_receipt(uri):
    if not uri:
        return None
    receipt_uri = uri.rstrip("/") + "/latest_step.json"
    tool = None
    if shutil.which("gcloud"):
        tool = ["gcloud", "storage", "cat", receipt_uri]
    elif shutil.which("gsutil"):
        tool = ["gsutil", "cat", receipt_uri]
    if tool is None:
        return {{"warning": "no gcloud/gsutil in PATH"}}
    try:
        res = subprocess.run(tool, capture_output=True, text=True, timeout=20)
        if res.returncode == 0 and res.stdout.strip():
            return json.loads(res.stdout)
        return {{"status": "absent", "rc": res.returncode}}
    except Exception as exc:
        return {{"error": f"{{type(exc).__name__}}: {{exc}}"}}


def _start_learner():
    EXCHANGE_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    log_fp = STDOUT_LOG.open("a")
    cmd = ["bash", str(LAUNCH_SCRIPT)] if LAUNCH_SCRIPT.is_file() else ["bash", "-lc", LEARNER_SHELL_CMD]
    proc = subprocess.Popen(cmd, stdout=log_fp, stderr=subprocess.STDOUT, start_new_session=True)
    return proc, log_fp


def _stop_proc(proc, log_fp):
    if proc is not None and proc.poll() is None:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except OSError:
            proc.terminate()
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except OSError:
                proc.kill()
    if log_fp is not None:
        try:
            log_fp.close()
        except OSError:
            pass


def run_keepalive_loop(max_heartbeats=0):
    proc, log_fp = None, None
    restarts = 0
    heartbeats = 0
    last_gcs_check = 0.0
    cached_gcs = None
    print(json.dumps({{
        "event": "colab_standalone_keepalive_start",
        "learner_url": LEARNER_URL,
        "idle_actor_url": IDLE_ACTOR_URL,
        "gcs_sync_uri": GCS_SYNC_URI,
        "heartbeat_s": HEARTBEAT_SECONDS,
    }}), flush=True)
    try:
        while True:
            if proc is None or proc.poll() is not None:
                if proc is not None:
                    exit_code = proc.returncode
                    _stop_proc(None, log_fp)
                    restarts += 1
                    print(json.dumps({{
                        "event": "colab_standalone_learner_restarting",
                        "exit_code": exit_code,
                        "restarts": restarts,
                        "backoff_s": RESTART_BACKOFF_SECONDS,
                    }}), flush=True)
                    time.sleep(RESTART_BACKOFF_SECONDS)
                proc, log_fp = _start_learner()
                print(json.dumps({{
                    "event": "colab_standalone_learner_started",
                    "pid": proc.pid,
                    "restarts": restarts,
                }}), flush=True)

            now = time.time()
            learner_health = _probe_json(LEARNER_URL + "/health")
            actor_health = _probe_json(IDLE_ACTOR_URL + "/health")
            last_step_evt = _last_jsonl_event(LEARNER_LOG, "tpu_rl_learner_step")
            last_gcs_evt = _last_jsonl_event(LEARNER_LOG, "tpu_rl_gcs_sync")
            if GCS_SYNC_URI and (now - last_gcs_check) >= max(300.0, HEARTBEAT_SECONDS * 3):
                cached_gcs = _probe_gcs_receipt(GCS_SYNC_URI)
                last_gcs_check = now

            heartbeats += 1
            print(json.dumps({{
                "event": "colab_standalone_heartbeat",
                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)),
                "heartbeat": heartbeats,
                "learner_pid": proc.pid,
                "restarts": restarts,
                "learner_step": learner_health.get("last_completed_step"),
                "pending_steps": learner_health.get("pending_steps"),
                "idle_actor_ready": actor_health.get("ready"),
                "idle_actor_state": actor_health.get("state"),
                "collector": learner_health.get("standalone_collector"),
                "last_step_logged": last_step_evt.get("step") if last_step_evt else None,
                "last_gcs_sync_step": last_gcs_evt.get("step") if last_gcs_evt else None,
                "gcs_receipt": cached_gcs,
            }}), flush=True)

            if max_heartbeats and heartbeats >= max_heartbeats:
                break
            time.sleep(HEARTBEAT_SECONDS)
    except KeyboardInterrupt:
        print(json.dumps({{"event": "colab_standalone_keepalive_interrupted"}}), flush=True)
    finally:
        _stop_proc(proc, log_fp)


if __name__ == "__main__":
    run_keepalive_loop()
'''


def _bundle_exclude(tarinfo: tarfile.TarInfo) -> tarfile.TarInfo | None:
    parts = Path(tarinfo.name).parts
    if any(p in ('__pycache__', '.pytest_cache', '.mypy_cache', 'node_modules') for p in parts):
        return None
    if tarinfo.name.endswith(('.pyc', '.pyo')):
        return None
    return tarinfo


def create_minimal_bundle(
    repo_root: Path,
    *,
    pools: Sequence[str | Path] = (),
    out_path: Path,
    include_paths: Sequence[str] = MINIMAL_REPO_PATHS,
) -> dict:
    """Create a minimal ``.tar.gz`` archive of repo code + ``ts-host/dist`` + selected Wave-20 pools."""
    repo_root = Path(repo_root).resolve()
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    included_repo: list[str] = []
    included_pools: list[str] = []
    with tarfile.open(out_path, 'w:gz') as tar:
        for rel in include_paths:
            src = repo_root / rel
            if src.exists():
                tar.add(src, arcname=f'natlang/{rel}', filter=_bundle_exclude)
                included_repo.append(rel)
        existing_pools = [Path(pool) for pool in pools if Path(pool).is_file()]
        for pool_path, arc_name in zip(existing_pools, _pool_archive_names(existing_pools)):
            tar.add(pool_path, arcname=f'standalone-rl/pools/{arc_name}')
            included_pools.append(str(pool_path))
    return {
        'bundle_path': str(out_path),
        'size_bytes': out_path.stat().st_size,
        'repo_paths': included_repo,
        'pools': included_pools,
    }


def build_deploy_plan(cfg: StandaloneConfig, *, repo_root: Path = REPO) -> dict:
    """Return a structured, unit-testable deployment plan without mutating the remote VM."""
    return {
        'host': cfg.host,
        'remote_root': cfg.remote_root,
        'repo_dir': cfg.resolved_repo_dir,
        'exchange_dir': cfg.resolved_exchange_dir,
        'work_dir': cfg.resolved_work_dir,
        'pools_dir': cfg.resolved_pools_dir,
        'checkpoint': cfg.checkpoint,
        'base': cfg.base,
        'learner_url': cfg.learner_url,
        'idle_actor_url': cfg.idle_actor_url,
        'gcs_sync_uri': cfg.gcs_sync_uri,
        'minimal_repo_paths': list(MINIMAL_REPO_PATHS),
        'local_pools': list(cfg.pools),
        'remote_pools': remote_pool_paths(cfg),
        'learner_cmd': build_learner_command(cfg, include_standalone_cmd=True),
        'collector_cmd': build_collector_command(cfg),
        'launch_script_path': f'{cfg.remote_root.rstrip("/")}/standalone-rl/run-standalone-tpu.sh',
        'keepalive_cell_path': f'{cfg.remote_root.rstrip("/")}/standalone-rl/busy_kernel_keepalive.py',
        'repo_root': str(repo_root),
    }


def deploy_to_colab(cfg: StandaloneConfig, *, repo_root: Path = REPO, dry_run: bool = False) -> dict:
    """Bundle minimal repo + ts-host/dist + pools and ship them with the launch script to ``cfg.host``."""
    plan = build_deploy_plan(cfg, repo_root=repo_root)
    if dry_run:
        return {'dry_run': True, **plan}

    launch_sh = build_launch_script(cfg)
    keepalive_py = generate_busy_kernel_keepalive_cell(cfg)

    with tempfile.TemporaryDirectory(prefix='natlang-tpu-bundle-') as tmpd:
        tmp = Path(tmpd)
        bundle_path = tmp / 'natlang-tpu-standalone.tar.gz'
        bundle_info = create_minimal_bundle(repo_root, pools=cfg.pools, out_path=bundle_path)
        script_local = tmp / 'run-standalone-tpu.sh'
        script_local.write_text(launch_sh)
        script_local.chmod(0o755)
        cell_local = tmp / 'busy_kernel_keepalive.py'
        cell_local.write_text(keepalive_py)

        remote_root = cfg.remote_root.rstrip('/')
        remote_bundle = f'{remote_root}/natlang-tpu-standalone.tar.gz'
        subprocess.run(
            ['ssh', cfg.host, f'mkdir -p {shlex.quote(remote_root + "/standalone-rl/pools")}'],
            check=True,
        )
        subprocess.run(['scp', str(bundle_path), f'{cfg.host}:{remote_bundle}'], check=True)
        subprocess.run(['scp', str(script_local), f'{cfg.host}:{plan["launch_script_path"]}'], check=True)
        subprocess.run(['scp', str(cell_local), f'{cfg.host}:{plan["keepalive_cell_path"]}'], check=True)
        subprocess.run(
            [
                'ssh', cfg.host,
                f'tar -xzf {shlex.quote(remote_bundle)} -C {shlex.quote(remote_root)} '
                f'&& chmod +x {shlex.quote(plan["launch_script_path"])} '
                f'&& rm -f {shlex.quote(remote_bundle)} '
                f'&& (test -d {shlex.quote(cfg.resolved_repo_dir + "/ts-host/node_modules")} '
                f'|| (cd {shlex.quote(cfg.resolved_repo_dir + "/ts-host")} '
                '&& PATH=/tools/node/bin:$PATH npm ci --no-audit --no-fund --silent))',
            ],
            check=True,
        )
    return {'dry_run': False, 'bundle': bundle_info, **plan}


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--host', default=DEFAULT_HOST, help=f'SSH alias of the Colab TPU VM (default: {DEFAULT_HOST})')
    p.add_argument('--remote-root', default=DEFAULT_REMOTE_ROOT)
    p.add_argument('--checkpoint', default='/content/natlang-work/checkpoints/start.pt')
    p.add_argument('--checkpoint-sha256', default=None)
    p.add_argument('--base', default='/content/natlang-work/base-lfm3')
    p.add_argument('--exchange-dir', default=None)
    p.add_argument('--state-dir', default=None)
    p.add_argument('--work-dir', default=None)
    p.add_argument('--learner-listen', default=DEFAULT_LEARNER_LISTEN)
    p.add_argument('--idle-actor-listen', default=DEFAULT_IDLE_ACTOR_LISTEN)
    p.add_argument('--idle-grace-s', type=float, default=DEFAULT_IDLE_GRACE_S)
    p.add_argument('--gcs-sync-uri', default=None, help='gs://bucket/prefix for atomic step + factor mirroring')
    p.add_argument('--pool', action='append', default=[], help='Wave-20 task pool cases.jsonl path (repeatable)')
    p.add_argument('--slots', type=int, default=DEFAULT_SLOTS, help='bounded collector rollout slots (default: 6)')
    p.add_argument('--group', type=int, default=8)
    p.add_argument('--min-groups', type=int, default=12)
    p.add_argument('--max-groups', type=int, default=24)
    p.add_argument('--pack-tokens', type=int, default=4096)
    p.add_argument('--activation-gb', type=float, default=22.0)
    p.add_argument('--lora-rank', type=int, default=32)
    p.add_argument('--lr', type=float, default=1e-4)
    p.add_argument('--max-sequence-tokens', type=int, default=32768,
                   help='cap rollout sequence length sent to the TPU learner (default: 32768)')
    p.add_argument('--sd-max-own-tokens', type=int, default=32768,
                   help='cap self-distillation own-trajectory token length (default: 32768)')
    p.add_argument('--heartbeat-s', type=float, default=DEFAULT_HEARTBEAT_S)
    p.add_argument('--busy-kernel-keepalive', action='store_true',
                   help='emit a pure-Python Colab Jupyter keepalive cell (zero torch imports)')
    p.add_argument('--emit-launch-script', action='store_true',
                   help='emit the VM shell launch script to stdout or --output')
    p.add_argument('--bundle-out', default=None, help='write the minimal tarball locally to PATH instead of SSH deploy')
    p.add_argument('--output', default=None, help='optional file path to write generated keepalive cell or launch script')
    p.add_argument('--dry-run', action='store_true', help='print deployment plan JSON without SSH/SCP')
    return p


def config_from_args(args: argparse.Namespace) -> StandaloneConfig:
    return StandaloneConfig(
        host=args.host,
        remote_root=args.remote_root,
        checkpoint=args.checkpoint,
        checkpoint_sha256=args.checkpoint_sha256,
        base=args.base,
        exchange_dir=args.exchange_dir,
        state_dir=args.state_dir,
        work_dir=args.work_dir,
        learner_listen=args.learner_listen,
        idle_actor_listen=args.idle_actor_listen,
        idle_grace_s=args.idle_grace_s,
        gcs_sync_uri=args.gcs_sync_uri,
        pools=tuple(args.pool or ()),
        slots=args.slots,
        group_size=args.group,
        min_groups=args.min_groups,
        max_groups=args.max_groups,
        pack_tokens=args.pack_tokens,
        activation_gb=args.activation_gb,
        lora_rank=args.lora_rank,
        lr=args.lr,
        max_sequence_tokens=args.max_sequence_tokens,
        sd_max_own_tokens=args.sd_max_own_tokens,
        heartbeat_s=args.heartbeat_s,
    )


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    cfg = config_from_args(args)
    if args.busy_kernel_keepalive:
        cell = generate_busy_kernel_keepalive_cell(cfg)
        if args.output:
            Path(args.output).write_text(cell)
        else:
            sys.stdout.write(cell)
        return 0
    if args.emit_launch_script:
        script = build_launch_script(cfg)
        if args.output:
            out = Path(args.output)
            out.write_text(script)
            out.chmod(0o755)
        else:
            sys.stdout.write(script)
        return 0
    if args.bundle_out:
        info = create_minimal_bundle(REPO, pools=cfg.pools, out_path=Path(args.bundle_out))
        print(json.dumps(info, indent=2))
        return 0
    result = deploy_to_colab(cfg, repo_root=REPO, dry_run=args.dry_run)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
