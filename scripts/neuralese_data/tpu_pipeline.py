#!/usr/bin/env python3
"""End-to-end Colab TPU orchestration for NatLang SFT and disaggregated RL.

Coordinates:
  1. ``acquire``: provisions a dedicated Colab TPU (V6E1 preferred, V5E1 fallback), configures
     its SSH alias & ControlMaster tunnel (forwarding local 18941 -> remote 8780), and runs the
     fast TPU-only bootstrap (~90s; skips SGLang/Node/MPS). Never touches unrelated sessions.
  2. ``smoke``: runs ``tpu_smoke.py --device tpu --compile`` on the TPU VM to verify TorchTPU
     before spending hours of training compute.
  3. ``start-rl-learner``: syncs the base checkpoint (SHA-verified, via Drive or tunnel), launches
     ``tpu_rl_learner.py serve --device tpu --compile --static-buckets --listen 127.0.0.1:8780``,
     and verifies ``GET http://127.0.0.1:<local-port>/health`` for ``grpo.py --disaggregated-url``.
  4. ``run-sft``: runs ``exp0_sft.py train --device tpu --static-buckets --factors-only`` on the
     TPU VM, pulls back compact ~130-500 MB FP32 LoRA factors, and merges locally on the DGX into
     a bit-exact native ``checkpoint.pt``.
  5. ``stop``: tears down ONLY the named NatLang TPU session cleanly to avoid idle CU burn.
"""
from __future__ import annotations

import argparse
import json
import os
import shlex
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO), str(HERE)]

from natlang_neuralese.common.execution_profile import colab_layout  # noqa: E402
from natlang_neuralese.common.hashing import sha256_file_hex_cached  # noqa: E402
from natlang_neuralese.train.learner_state import merge_factors_to_checkpoint  # noqa: E402
import pop_rl_actor  # noqa: E402

COLAB = os.environ.get('NATLANG_COLAB_CLI', str(Path.home() / '.local/bin/colab'))
DEFAULT_SESSION = 'natlang-tpu'
DEFAULT_ALIAS = 'colab-tpu'
DEFAULT_LOCAL_PORT = 18941
DEFAULT_REMOTE_PORT = 8780
DEFAULT_ORDER = ('V6E1', 'V5E1')


def ensure_ssh_alias(alias: str, session: str, *, config_path: Path | None = None) -> bool:
    """Ensure ``~/.ssh/config`` has a ProxyCommand stanza for ``alias`` pointing at ``session``."""
    cfg_path = config_path or (Path.home() / '.ssh' / 'config')
    cfg_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    existing = cfg_path.read_text() if cfg_path.exists() else ''
    header = f'Host {alias}'
    if any(line.strip() == header for line in existing.splitlines()):
        return False
    block = (
        f'\nHost {alias}\n'
        f'    User root\n'
        f'    ProxyCommand {COLAB} --auth=adc ssh --proxy-mode -s {session}\n'
        f'    StrictHostKeyChecking accept-new\n'
        f'    UserKnownHostsFile ~/.ssh/known_hosts.colab\n'
        f'    ServerAliveInterval 30\n'
        f'    ControlMaster auto\n'
        f'    ControlPath ~/.ssh/cm-%r@%h:%p\n'
        f'    ControlPersist 600\n'
    )
    cfg_path.write_text(existing.rstrip('\n') + '\n' + block)
    cfg_path.chmod(0o600)
    return True


def build_tpu_sft_args(
    *,
    chains_remote: str,
    checkpoint_remote: str,
    base_remote: str,
    out_dir_remote: str,
    factors_dir_remote: str,
    layout: dict,
    epochs: int = 2,
    lr: float = 5e-5,
    lora_rank: int = 64,
    batch_loss_tokens: int = 30000,
    ambient_p_clean: float = 0.75,
    val_chains_remote: list[str] | None = None,
    extra_args: list[str] | None = None,
) -> list[str]:
    """Construct the TPU-native ``exp0_sft.py train`` argument vector sized from ``colab_layout``."""
    box = layout['learner_alone']
    argv = [
        'train',
        '--chains', chains_remote,
        '--checkpoint', checkpoint_remote,
        '--base', base_remote,
        '--out-dir', out_dir_remote,
        '--export-factors-dir', factors_dir_remote,
        '--factors-only',
        '--device', 'tpu',
        '--static-buckets',
        '--prefix-tree-mode', 'off',
        '--pack-tokens', str(box.get('pack_tokens', 4096)),
        '--activation-gb', str(box.get('activation_gib', 10)),
        '--epochs', str(epochs),
        '--lr', str(lr),
        '--lora-rank', str(lora_rank),
        '--batch-loss-tokens', str(batch_loss_tokens),
        '--ambient-p-clean', str(ambient_p_clean),
        '--context-masks', 'off',
        '--open-goal-mix-check', 'off',
        '--resume',
        '--state-save-minutes', '10',
    ]
    for vc in val_chains_remote or ():
        argv.extend(['--val-chains', vc])
    if extra_args:
        argv.extend(extra_args)
    return argv


def build_tpu_rl_learner_args(
    *,
    exchange_remote: str,
    state_remote: str,
    checkpoint_remote: str,
    checkpoint_sha256: str,
    base_remote: str,
    remote_port: int,
    layout: dict,
    lora_rank: int = 32,
    lr: float = 1e-4,
    compile_layers: bool = True,
    extra_args: list[str] | None = None,
) -> list[str]:
    """Construct the TPU-native ``tpu_rl_learner.py serve`` argument vector sized from ``colab_layout``."""
    box = layout['learner_alone']
    argv = [
        'serve',
        '--exchange-dir', exchange_remote,
        '--state-dir', state_remote,
        '--listen', f'127.0.0.1:{int(remote_port)}',
        '--checkpoint', checkpoint_remote,
        '--checkpoint-sha256', checkpoint_sha256,
        '--base', base_remote,
        '--device', 'tpu',
        '--compile' if compile_layers else '--no-compile',
        '--static-buckets',
        '--lora-rank', str(lora_rank),
        '--lr', str(lr),
        '--pack-tokens', str(box.get('pack_tokens', 4096)),
        '--activation-gb', str(box.get('activation_gib', 10)),
        '--resume',
    ]
    if extra_args:
        argv.extend(extra_args)
    return argv


def _list_colab_sessions() -> list[dict]:
    from scripts.colab.session_keeper import parse_sessions
    res = subprocess.run([COLAB, '--auth=adc', 'sessions'], capture_output=True, text=True, timeout=120, check=True)
    return parse_sessions(res.stdout)


def adopt_colab_assignment(endpoint: str, session_name: str) -> bool:
    """Adopt an active unnamed `[?]` Colab TPU assignment into colab-cli's StateStore instead of killing it."""
    colab_path = Path(COLAB)
    if not colab_path.is_file():
        return False
    first_line = colab_path.read_text(encoding='utf-8', errors='replace').splitlines()[0].strip()
    colab_py = first_line[2:].strip() if first_line.startswith('#!') else sys.executable
    script = (
        "import sys\n"
        "from datetime import datetime, timedelta, timezone\n"
        "from colab_cli.auth import AuthProvider, get_credentials\n"
        "from colab_cli.client import Client\n"
        "from colab_cli.common import Prod\n"
        "from colab_cli.state import SessionState, StateStore\n"
        "endpoint, name = sys.argv[1], sys.argv[2]\n"
        "creds = get_credentials(provider=AuthProvider.ADC)\n"
        "c = Client(Prod, creds)\n"
        "store = StateStore()\n"
        "for a in c.list_assignments():\n"
        "    if a.endpoint != endpoint:\n"
        "        continue\n"
        "    proxy = getattr(a, 'runtime_proxy_info', None)\n"
        "    if not proxy or not getattr(proxy, 'token', None) or not getattr(proxy, 'url', None):\n"
        "        proxy = c.refresh_connection(a.endpoint)\n"
        "    expires = None\n"
        "    if getattr(proxy, 'token_expires_in_seconds', None):\n"
        "        expires = datetime.now(timezone.utc) + timedelta(seconds=int(proxy.token_expires_in_seconds))\n"
        "    store.add(SessionState(\n"
        "        name=name,\n"
        "        token=proxy.token,\n"
        "        url=proxy.url,\n"
        "        endpoint=a.endpoint,\n"
        "        token_expires_at=expires,\n"
        "        variant=str(getattr(a.variant, 'value', a.variant) or 'TPU'),\n"
        "        accelerator=str(getattr(a.accelerator, 'value', a.accelerator) or 'V6E1'),\n"
        "        machine_shape=str(getattr(a.machine_shape, 'value', a.machine_shape) or 'STANDARD'),\n"
        "    ))\n"
        "    print('ADOPTED_OK')\n"
        "    break\n"
    )
    res = subprocess.run([colab_py, '-c', script, endpoint, session_name], capture_output=True, text=True, timeout=60)
    return res.returncode == 0 and 'ADOPTED_OK' in res.stdout


def cmd_acquire(args: argparse.Namespace) -> None:
    session = args.session
    alias = args.alias
    order = tuple(x.strip().upper() for x in args.order.split(',') if x.strip())
    ensure_ssh_alias(alias, session)

    sessions = _list_colab_sessions()
    existing = next((s for s in sessions if s['name'] == session), None)
    assigned_hw = existing['hardware'] if existing else None
    if existing is None:
        tier_timeout = int(getattr(args, 'tier_timeout', 360) or 360)
        for tier in order:
            before_endpoints = {s['endpoint'] for s in _list_colab_sessions() if s.get('endpoint')}
            print(json.dumps({'event': 'requesting_colab_tpu', 'session': session, 'tier': tier}), flush=True)
            env = {
                **os.environ,
                'COLAB_CLI_ASSIGN_RETRIES': str(args.retries),
                'COLAB_CLI_REQUEST_TIMEOUT': str(max(360, tier_timeout)),
            }
            try:
                subprocess.run(
                    [COLAB, '--auth=adc', 'new', '-s', session, '--tpu', tier],
                    capture_output=True, text=True, timeout=max(360, tier_timeout), env=env,
                )
            except subprocess.TimeoutExpired:
                print(json.dumps({'event': 'colab_tpu_tier_timeout', 'session': session, 'tier': tier, 'timeout_s': tier_timeout}), flush=True)
            sessions = _list_colab_sessions()
            got = next((s for s in sessions if s['name'] == session), None)
            if got and got['hardware'].strip().upper() == tier:
                assigned_hw = got['hardware'].strip().upper()
                break
            if got:
                subprocess.run([COLAB, '--auth=adc', 'stop', '-s', session], capture_output=True, timeout=300)
            # If Google provisioned the requested TPU tier right around a client read timeout,
            # ADOPT the live unnamed `[?]` assignment into colab-cli's StateStore instead of killing it!
            adopted = False
            for s in sessions:
                ep = s.get('endpoint')
                hw = str(s.get('hardware') or '').strip().upper()
                if s.get('name') == '?' and ep and ep not in before_endpoints and hw == tier:
                    if adopt_colab_assignment(ep, session):
                        print(json.dumps({'event': 'adopted_unnamed_colab_tpu', 'session': session, 'endpoint': ep, 'hardware': hw}), flush=True)
                        assigned_hw = hw
                        adopted = True
                        break
            if adopted:
                break
        if not assigned_hw:
            raise SystemExit(f'Could not acquire any TPU tier from {order}')

    # Ensure persistent ControlMaster tunnel forwarding local_port -> remote_port
    unit_name = f'colab-{session}-tunnel'
    subprocess.run(['ssh-keygen', '-f', str(Path.home() / '.ssh/known_hosts.colab'), '-R', alias],
                   capture_output=True, timeout=30)
    tunnel_cmd = [
        sys.executable, str(REPO / 'scripts/colab/tunnel.py'),
        '--alias', alias,
        '--forward', f'{args.local_port}:{args.remote_port}',
    ]
    subprocess.run(['systemctl', '--user', 'stop', f'{unit_name}.service'], capture_output=True, timeout=30)
    subprocess.run(['systemctl', '--user', 'reset-failed', f'{unit_name}.service'], capture_output=True, timeout=30)
    subprocess.run(['systemd-run', '--user', '--unit', unit_name, '--property=Restart=on-failure',
                    '--property=RestartSec=10', *tunnel_cmd], check=True, timeout=60)

    for _ in range(30):
        if pop_rl_actor.host_reachable(alias, timeout=20):
            break
        time.sleep(5)
    else:
        raise SystemExit(f'Tunnel to {alias} ({session}) did not come up in time')

    commit = args.commit or subprocess.check_output(['git', '-C', str(REPO), 'rev-parse', 'HEAD'], text=True).strip()
    # Fast TPU-only bootstrap (~90s; skips SGLang, Node, MPS)
    ready_check = pop_rl_actor.ssh_host(alias, 'cat /content/natlang-work/colab-ready.json 2>/dev/null || true', check=False)
    if '"ready": true' not in ready_check or args.rebootstrap:
        subprocess.run(['scp', '-q', str(REPO / 'scripts/colab/bootstrap.py'), f'{alias}:/content/bootstrap.py'],
                       check=True, timeout=180)
        pop_rl_actor.ssh_host(
            alias,
            f'mkdir -p /content/natlang-work && cd /content && '
            f'setsid nohup python3 /content/bootstrap.py --mode tpu --commit {shlex.quote(commit)} '
            f'> /content/natlang-work/bootstrap.log 2>&1 < /dev/null &',
            timeout=60,
        )
        deadline = time.time() + 1800
        while time.time() < deadline:
            out = pop_rl_actor.ssh_host(alias, 'cat /content/natlang-work/colab-ready.json 2>/dev/null || true', check=False)
            if '"ready": true' in out:
                break
            time.sleep(10)
        else:
            tail = pop_rl_actor.ssh_host(alias, 'tail -n 30 /content/natlang-work/bootstrap.log', check=False)
            raise SystemExit(f'TPU bootstrap timed out:\n{tail}')

    hw = pop_rl_actor.colab_hardware(alias)
    layout = colab_layout(hw)
    print(json.dumps({
        'event': 'colab_tpu_ready',
        'session': session,
        'alias': alias,
        'assigned_hw': assigned_hw,
        'hardware': hw,
        'layout': layout['learner_alone'],
        'tunnel_url': f'http://127.0.0.1:{args.local_port}',
    }, indent=2), flush=True)


def cmd_smoke(args: argparse.Namespace) -> None:
    cfg = pop_rl_actor.host_config('colab', host=args.host)
    commit = args.commit or subprocess.check_output(['git', '-C', str(REPO), 'rev-parse', 'HEAD'], text=True).strip()
    pop_rl_actor.colab_checkout(args.host, cfg, commit)
    cmd = [cfg['python'], '-u', f'{cfg["repo"]}/scripts/neuralese_data/tpu_smoke.py',
           '--device', 'tpu', '--tiny', '--compile', '--static-buckets', '--steps', str(args.steps)]
    out = pop_rl_actor.ssh_host(args.host, f'. {shlex.quote(cfg["env"])} && {shlex.join(cmd)}', timeout=900)
    print(out, flush=True)


def cmd_start_rl_learner(args: argparse.Namespace) -> None:
    host = args.host
    cfg = pop_rl_actor.host_config('colab', host=host)
    commit = args.commit or subprocess.check_output(['git', '-C', str(REPO), 'rev-parse', 'HEAD'], text=True).strip()
    pop_rl_actor.colab_checkout(host, cfg, commit)

    hw = pop_rl_actor.colab_hardware(host)
    layout = colab_layout(hw)
    ckpt_sha = args.checkpoint_sha256 or sha256_file_hex_cached(Path(args.checkpoint))
    pop_rl_actor.ensure_remote_checkpoint(host, cfg, args.checkpoint, ckpt_sha)
    remote_ckpt = f'{cfg["checkpoints"]}/{ckpt_sha}.pt'
    remote_run = f'{cfg["work_root"]}/rl-{args.run_name}'
    exchange_remote = f'{remote_run}/exchange'
    state_remote = f'{remote_run}/learner-state'
    pop_rl_actor.ssh_host(host, shlex.join(['mkdir', '-p', exchange_remote]), timeout=60)

    if args.restore_state:
        from natlang_neuralese.train.disaggregated_rl import validate_remote_state
        state = Path(args.restore_state)
        validate_remote_state(state, expected_base=ckpt_sha)
        if pop_rl_actor.sft_state_push_needed(host, remote_run, state):
            pop_rl_actor.push_learner_state(host, cfg, remote_run, state, run_name=args.run_name)

    argv = build_tpu_rl_learner_args(
        exchange_remote=exchange_remote,
        state_remote=state_remote,
        checkpoint_remote=remote_ckpt,
        checkpoint_sha256=ckpt_sha,
        base_remote=cfg['base'],
        remote_port=args.remote_port,
        layout=layout,
        lora_rank=args.lora_rank,
        lr=args.lr,
        compile_layers=not args.no_compile,
    )
    full_cmd = [cfg['python'], '-u', f'{cfg["repo"]}/scripts/neuralese_data/tpu_rl_learner.py', *argv]
    q = shlex.quote
    inner = f'. {q(cfg["env"])} && exec {shlex.join(full_cmd)}'
    # Stop any previous learner on the same run dir before starting fresh/resuming.
    # TorchTPU processes in C++ kernels can ignore SIGTERM; wait briefly and SIGKILL so the new
    # process never collides on libtpu lock or hits the stale process's /health endpoint.
    pop_rl_actor.ssh_host(
        host,
        f'if [ -f {q(remote_run + "/learner.pid")} ]; then '
        f'OLD_PID="$(cat {q(remote_run + "/learner.pid")})"; '
        f'if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then '
        f'kill "$OLD_PID" 2>/dev/null || true; '
        f'for _ in 1 2 3 4 5; do kill -0 "$OLD_PID" 2>/dev/null || break; sleep 1; done; '
        f'kill -0 "$OLD_PID" 2>/dev/null && kill -9 "$OLD_PID" 2>/dev/null || true; '
        f'sleep 1; fi; fi; '
        f'setsid nohup bash -c {q(inner)} >> {q(remote_run + "/learner.log")} 2>&1 < /dev/null & echo $! > {q(remote_run + "/learner.pid")}',
        timeout=60,
    )
    pop_rl_actor.forward_port(host, args.local_port, args.remote_port)

    health_url = f'http://127.0.0.1:{args.local_port}/health'
    deadline = time.time() + float(args.ready_seconds)
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=10) as resp:
                if resp.status == 200:
                    payload = json.loads(resp.read().decode('utf-8'))
                    if payload.get('ok'):
                        print(json.dumps({
                            'event': 'disaggregated_tpu_rl_learner_ready',
                            'url': f'http://127.0.0.1:{args.local_port}',
                            'health': payload,
                            'remote_run': remote_run,
                        }, indent=2), flush=True)
                        return
        except Exception:
            pass
        time.sleep(5)
    tail = pop_rl_actor.ssh_host(host, f'tail -n 30 {q(remote_run + "/learner.log")}', check=False)
    raise SystemExit(f'TPU RL learner did not become healthy at {health_url}:\n{tail}')


def cmd_run_sft(args: argparse.Namespace) -> None:
    host = args.host
    cfg = pop_rl_actor.host_config('colab', host=host)
    commit = args.commit or subprocess.check_output(['git', '-C', str(REPO), 'rev-parse', 'HEAD'], text=True).strip()
    pop_rl_actor.colab_checkout(host, cfg, commit)

    hw = pop_rl_actor.colab_hardware(host)
    layout = colab_layout(hw)
    ckpt_sha = args.checkpoint_sha256 or sha256_file_hex_cached(Path(args.checkpoint))
    chains_sha = sha256_file_hex_cached(Path(args.chains))

    remote_run = f'{cfg["work_root"]}/sft-{args.run_name}'
    remote_factors = f'{remote_run}/factors'
    remote_chains = f'{remote_run}/chains.pkl'
    pop_rl_actor.ssh_host(host, shlex.join(['mkdir', '-p', cfg['checkpoints'], remote_run]), timeout=60)
    pop_rl_actor.ship_file(args.chains, remote_chains, host, cfg, chains_sha)
    pop_rl_actor.ensure_remote_checkpoint(host, cfg, args.checkpoint, ckpt_sha)
    remote_ckpt = f'{cfg["checkpoints"]}/{ckpt_sha}.pt'

    val_remotes = []
    for idx, vc in enumerate(args.val_chains or ()):
        vc_sha = sha256_file_hex_cached(Path(vc))
        vr = f'{remote_run}/val-{idx}-{Path(vc).name}'
        pop_rl_actor.ship_file(vc, vr, host, cfg, vc_sha)
        val_remotes.append(vr)

    sft_argv = build_tpu_sft_args(
        chains_remote=remote_chains,
        checkpoint_remote=remote_ckpt,
        base_remote=cfg['base'],
        out_dir_remote=remote_run,
        factors_dir_remote=remote_factors,
        layout=layout,
        epochs=args.epochs,
        lr=args.lr,
        lora_rank=args.lora_rank,
        batch_loss_tokens=args.batch_loss_tokens,
        ambient_p_clean=args.ambient_p_clean,
        val_chains_remote=val_remotes,
    )
    from natlang_neuralese.common import data_registry
    cmd = ['/usr/bin/env', f'{data_registry.ALLOW_ENV}=1', cfg['python'], '-u',
           f'{cfg["repo"]}/scripts/neuralese_data/exp0_sft.py', *sft_argv]
    rc = pop_rl_actor.run_detached(host, cfg, remote_run, cmd, poll_seconds=20)
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    for fname, lname in (('train.jsonl', 'train.jsonl'), ('learner.log', 'train.log')):
        try:
            pop_rl_actor.sync_from_remote(f'{remote_run}/{fname}', str(out_dir / lname), host, attempts=2)
        except Exception:
            pass
    if rc != 0:
        raise SystemExit(f'TPU SFT exited with status {rc}; inspect {out_dir / "train.log"}')

    local_factors = out_dir / 'factors'
    pop_rl_actor.sync_from_remote(f'{remote_factors}/', f'{local_factors}/', host, attempts=3)
    merged = merge_factors_to_checkpoint(args.checkpoint, local_factors, out_dir / 'checkpoint.pt')
    print(json.dumps({'event': 'colab_tpu_sft_complete', 'factors_dir': str(local_factors), 'merged': merged}, indent=2), flush=True)


def rotation_candidate_tiers(
    order: tuple[str, ...],
    *,
    current_hw: str,
    uptime_s: float | None,
    rotate_after_hours: float = 21.5,
    fallback_grace_hours: float = 1.0,
) -> tuple[str, ...]:
    """Return replacement TPU tiers to probe before Colab's ~24h hard VM lifetime cap."""
    if rotate_after_hours <= 0 or uptime_s is None or not order:
        return ()
    uptime_h = float(uptime_s) / 3600.0
    if uptime_h < rotate_after_hours:
        return ()
    preferred = order[0].strip().upper()
    if current_hw.strip().upper() == preferred and uptime_h < rotate_after_hours + fallback_grace_hours:
        return (preferred,)
    return tuple(t.strip().upper() for t in order if t.strip())


def remote_vm_uptime_seconds(alias: str) -> float | None:
    """Read Linux VM uptime seconds from `/proc/uptime` over SSH."""
    out = pop_rl_actor.ssh_host(alias, 'cat /proc/uptime 2>/dev/null || true', check=False).strip()
    if not out:
        return None
    try:
        return float(out.split()[0])
    except (ValueError, IndexError):
        return None


def cmd_check_rotation(args: argparse.Namespace) -> None:
    """Inspect live Colab TPU VM uptime and report whether proactive pre-24h rotation is due."""
    order = tuple(x.strip().upper() for x in args.order.split(',') if x.strip())
    sessions = _list_colab_sessions()
    existing = next((s for s in sessions if s['name'] == args.session), None)
    if existing is None:
        print(json.dumps({'event': 'tpu_rotation_check', 'session': args.session, 'action': 'offline'}), flush=True)
        return
    current_hw = existing['hardware'].strip().upper()
    uptime_s = remote_vm_uptime_seconds(args.alias)
    candidates = rotation_candidate_tiers(
        order,
        current_hw=current_hw,
        uptime_s=uptime_s,
        rotate_after_hours=float(args.rotate_after_hours),
    )
    print(json.dumps({
        'event': 'tpu_rotation_check',
        'session': args.session,
        'alias': args.alias,
        'hardware': current_hw,
        'uptime_hours': None if uptime_s is None else round(uptime_s / 3600.0, 2),
        'rotate_after_hours': float(args.rotate_after_hours),
        'action': 'rotate' if candidates else 'hold',
        'candidate_tiers': list(candidates),
    }), flush=True)


def cmd_stop(args: argparse.Namespace) -> None:
    session = args.session
    subprocess.run(['systemctl', '--user', 'stop', f'colab-{session}-tunnel.service'], capture_output=True, timeout=30)
    res = subprocess.run([COLAB, '--auth=adc', 'stop', '-s', session], capture_output=True, text=True, timeout=300)
    print(json.dumps({'event': 'colab_tpu_stopped', 'session': session, 'rc': res.returncode,
                      'output': (res.stdout + res.stderr).strip()[-300:]}), flush=True)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='command', required=True)

    a = sub.add_parser('acquire')
    a.add_argument('--session', default=DEFAULT_SESSION)
    a.add_argument('--alias', default=DEFAULT_ALIAS)
    a.add_argument('--order', default=','.join(DEFAULT_ORDER))
    a.add_argument('--local-port', type=int, default=DEFAULT_LOCAL_PORT)
    a.add_argument('--remote-port', type=int, default=DEFAULT_REMOTE_PORT)
    a.add_argument('--commit', default=None)
    a.add_argument('--retries', type=int, default=2)
    a.add_argument('--tier-timeout', type=int, default=300)
    a.add_argument('--rebootstrap', action='store_true')

    sm = sub.add_parser('smoke')
    sm.add_argument('--host', default=DEFAULT_ALIAS)
    sm.add_argument('--commit', default=None)
    sm.add_argument('--steps', type=int, default=3)

    rl = sub.add_parser('start-rl-learner')
    rl.add_argument('--host', default=DEFAULT_ALIAS)
    rl.add_argument('--checkpoint', required=True)
    rl.add_argument('--checkpoint-sha256', default=None)
    rl.add_argument('--run-name', required=True)
    rl.add_argument('--local-port', type=int, default=DEFAULT_LOCAL_PORT)
    rl.add_argument('--restore-state', help='Verified remote-learner-state/step-N directory on the coordinator')
    rl.add_argument('--remote-port', type=int, default=DEFAULT_REMOTE_PORT)
    rl.add_argument('--lora-rank', type=int, default=32)
    rl.add_argument('--lr', type=float, default=1e-4)
    rl.add_argument('--no-compile', action='store_true')
    rl.add_argument('--commit', default=None)
    rl.add_argument('--ready-seconds', type=int, default=600)

    sft = sub.add_parser('run-sft')
    sft.add_argument('--host', default=DEFAULT_ALIAS)
    sft.add_argument('--chains', required=True)
    sft.add_argument('--val-chains', action='append', default=[])
    sft.add_argument('--checkpoint', required=True)
    sft.add_argument('--checkpoint-sha256', default=None)
    sft.add_argument('--out-dir', required=True)
    sft.add_argument('--run-name', required=True)
    sft.add_argument('--epochs', type=int, default=2)
    sft.add_argument('--lr', type=float, default=5e-5)
    sft.add_argument('--lora-rank', type=int, default=64)
    sft.add_argument('--batch-loss-tokens', type=int, default=30000)
    sft.add_argument('--ambient-p-clean', type=float, default=0.75)
    sft.add_argument('--commit', default=None)

    cr = sub.add_parser('check-rotation')
    cr.add_argument('--session', default=DEFAULT_SESSION)
    cr.add_argument('--alias', default=DEFAULT_ALIAS)
    cr.add_argument('--order', default=','.join(DEFAULT_ORDER))
    cr.add_argument('--rotate-after-hours', type=float, default=21.5)

    st = sub.add_parser('stop')
    st.add_argument('--session', default=DEFAULT_SESSION)
    return p


def main() -> None:
    args = build_parser().parse_args()
    {
        'acquire': cmd_acquire,
        'smoke': cmd_smoke,
        'start-rl-learner': cmd_start_rl_learner,
        'run-sft': cmd_run_sft,
        'check-rotation': cmd_check_rotation,
        'stop': cmd_stop,
    }[args.command](args)


if __name__ == '__main__':
    main()
