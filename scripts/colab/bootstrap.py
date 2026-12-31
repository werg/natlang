#!/usr/bin/env python3
"""Colab G4 VM bootstrap (lfm3opti.md §2, async-train.md §1): notebook cell or CLI entrypoint.

Installs Tailscale with userspace networking (``tailscaled --tun=userspace-networking``), joins the tailnet, starts
``sshd`` with authorized keys, clones the natlang repo at a pinned commit, sets up the environment the DGX uses
(``.venv-neuralese`` with the shared requirements list ``training/neuralese/docker/requirements.txt`` over Colab's
torch, the repository on ``PYTHONPATH`` through ``natlang-env.sh``: the tree is not a package), installs natlang's SGLang
fork at the commit ``training/neuralese/sglang-fork.json`` pins into its own venv, Node >= 22.13 for ts-host and builds
it, fetches the base LFM3-1.7B (not gated; ``HF_TOKEN`` from the environment if set), starts the CUDA MPS daemon (the
SFT learner and a capped actor share the GPU), probes GPU SKU / VRAM / host RAM / driver and writes
``colab-ready.json``.

Secrets never reach the output: the Tailscale auth key goes to tailscale as ``--auth-key=file:`` from a 0600 file
removed after the join, and every logged command and failure message is redacted.

Notebook usage (keys from Colab secrets, never pasted into a cell's output):
    from google.colab import userdata
    from scripts.colab.bootstrap import bootstrap
    info = bootstrap(tailscale_authkey=userdata.get('TAILSCALE_AUTHKEY'), ssh_authorized_key='ssh-ed25519 ...',
                     commit='main')

CLI usage (TAILSCALE_AUTHKEY / SSH_AUTHORIZED_KEY in the environment):
    python scripts/colab/bootstrap.py [--commit SHA] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import subprocess
import sys
import time
from pathlib import Path

DEFAULT_REPO_URL = 'https://github.com/werg/natlang.git'
DEFAULT_BASE_MODEL = 'LiquidAI/LFM3-1.7B'
DEFAULT_BASE_REVISION = '40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd'
DEFAULT_COLAB_ROOT = Path(os.environ.get('NATLANG_COLAB_ROOT', '/content/natlang-work'))
NODE_MIN = (22, 13)
NODE_VERSION = '24.11.1'
REDACTED = '<redacted>'

_SECRETS: list[str] = []


def redact(text: str) -> str:
    """``text`` with every registered secret and anything shaped like a Tailscale or HF key replaced."""
    for secret in _SECRETS:
        if secret:
            text = text.replace(secret, REDACTED)
    return re.sub(r'(tskey-[A-Za-z0-9_-]+|hf_[A-Za-z0-9]{20,})', REDACTED, text)


def _log(event: str, **fields) -> None:
    print(redact(json.dumps({'at': round(time.time(), 1), 'hook': 'colab_bootstrap', 'event': event, **fields})),
          flush=True)


def _run(cmd: list[str] | str, *, shell: bool = False, dry_run: bool = False, check: bool = True,
         cwd: str | Path | None = None, env: dict | None = None) -> str:
    rendered = redact(cmd if isinstance(cmd, str) else shlex.join(map(str, cmd)))
    _log('exec', cmd=rendered, dry_run=dry_run)
    if dry_run:
        return ''
    res = subprocess.run(cmd, shell=shell, cwd=cwd, env=env, text=True, capture_output=True)
    if check and res.returncode != 0:
        raise RuntimeError(f'bootstrap command failed ({res.returncode}): {rendered}\n{redact(res.stderr[-2000:])}')
    return res.stdout


def tailscaled_start_command(ts_state: Path, root: Path, daemon: str = 'tailscaled') -> str:
    """Start tailscaled unless it runs. ``pgrep -x`` matches the process name exactly: ``pgrep -f tailscaled`` matched
    this very ``sh -c`` command line, so the daemon never started."""
    sock, state = ts_state / 'tailscaled.sock', ts_state / 'tailscaled.state'
    q = lambda p: shlex.quote(str(p))
    return (f'pgrep -x {daemon} >/dev/null 2>&1 || (nohup {daemon} --tun=userspace-networking --statedir={q(ts_state)} '
            f'--state={q(state)} --socket={q(sock)} > {q(root / "tailscaled.log")} 2>&1 & '
            f'for i in $(seq 30); do test -S {q(sock)} && exit 0; sleep 1; done; exit 1)')


def node_ok(version: str) -> bool:
    match = re.match(r'v?(\d+)\.(\d+)', version.strip())
    return bool(match) and (int(match.group(1)), int(match.group(2))) >= NODE_MIN


TPU_REQUIREMENTS = (
    'transformers',
    'peft',
    'accelerate',
    'safetensors',
    'huggingface_hub',
    'numpy',
    'zstandard==0.25.0',
    'pytest',
)

# Grammar masking (`tool_grammar.py`) needs xgrammar + apache-tvm-ffi; install --no-deps on TPU VMs
# so xgrammar's Linux x86_64 `triton` metadata never pulls CUDA wheels over preinstalled TorchTPU.
TPU_NO_DEPS_REQUIREMENTS = (
    'xgrammar==0.2.7',
    'apache-tvm-ffi',
    'lattice-memory @ git+https://github.com/werg/lattice-memory.git@1783f0ef7d29c7feb13638d9f3894bde75fcd85c',
)


TPU_ENV_PREFIXES = (
    'TPU_',
    'PJRT_',
    'XRT_',
    'VBAR_',
    'SLICE_BUILDER_',
    'TBE_',
    'COLAB_IMAGE_TYPE',
    'LIBTPU_',
)


def _tpu_runtime_env(proc_environ: Path = Path('/proc/1/environ')) -> dict[str, str]:
    """Collect container TPU env vars (which sshd strips) from PID 1 and the current process."""
    found: dict[str, str] = {}
    try:
        raw = proc_environ.read_bytes().split(b'\0')
    except OSError:
        raw = []
    for item in raw:
        text = item.decode('utf-8', 'ignore')
        if '=' in text:
            k, v = text.split('=', 1)
            if k.startswith(TPU_ENV_PREFIXES):
                found[k] = v
    for k, v in os.environ.items():
        if k.startswith(TPU_ENV_PREFIXES):
            found[k] = v
    return found


def env_script(
    repo_dir: Path,
    venv_dir: Path,
    node_bin: Path | None,
    root: Path,
    *,
    mode: str = 'gpu',
    tpu_env: dict[str, str] | None = None,
) -> str:
    """natlang-env.sh: what a DGX ledger unit sets (NATLANG_REPO, PYTHONPATH over the repository, HF offline after the
    fetch), plus Node/MPS on GPU VMs or static-bucket + TPU container env vars on TPU VMs."""
    path_parts = [str(venv_dir / 'bin')]
    if node_bin is not None:
        path_parts.insert(0, str(node_bin))
    lines = [
        f'export NATLANG_REPO={shlex.quote(str(repo_dir))}',
        f'export PYTHONPATH={shlex.quote(f"{repo_dir}/training/neuralese:{repo_dir}:{repo_dir}/scripts/neuralese_data")}',
        f'export PATH={":".join(shlex.quote(p) for p in path_parts)}:$PATH',
        'export HF_HUB_OFFLINE=1',
        f'export HF_HOME={shlex.quote(str(root / "hf"))}',
        'export OMP_NUM_THREADS=2 MKL_NUM_THREADS=1',
    ]
    if mode == 'tpu':
        lines.append('export NATLANG_STATIC_BUCKETS=1')
        runtime_env = _tpu_runtime_env() if tpu_env is None else dict(tpu_env)
        for k in sorted(runtime_env):
            lines.append(f'export {k}={shlex.quote(runtime_env[k])}')
        tcmalloc = Path('/usr/lib/x86_64-linux-gnu/libtcmalloc_minimal.so.4')
        if tcmalloc.is_file():
            lines.append(f'export LD_PRELOAD={shlex.quote(str(tcmalloc))}')
    else:
        lines.extend([
            f'export CUDA_MPS_PIPE_DIRECTORY={shlex.quote(str(root / "mps/pipe"))}',
            f'export CUDA_MPS_LOG_DIRECTORY={shlex.quote(str(root / "mps/log"))}',
        ])
    lines.append('')
    return '\n'.join(lines)


def detect_bootstrap_mode(mode: str = 'auto') -> str:
    """Resolve ``'auto'`` to ``'tpu'`` on a native TorchTPU VM (no nvidia-smi) or ``'gpu'`` on a CUDA VM."""
    if mode in ('gpu', 'tpu'):
        return mode
    if mode != 'auto':
        raise ValueError(f'unsupported bootstrap mode {mode!r}; expected auto, gpu, or tpu')
    try:
        res = subprocess.run(['nvidia-smi', '-L'], capture_output=True, text=True, timeout=10)
        if res.returncode == 0 and 'GPU ' in res.stdout:
            return 'gpu'
    except OSError:
        pass
    if (os.environ.get('TPU_NAME') or os.environ.get('COLAB_TPU_ADDR')
            or os.environ.get('PJRT_DEVICE', '').upper() == 'TPU'
            or Path('/dev/vfio').exists()):
        return 'tpu'
    try:
        import torch
        acc = getattr(torch, 'accelerator', None)
        if acc is not None and acc.is_available() and getattr(acc.current_accelerator(), 'type', None) == 'tpu':
            return 'tpu'
    except Exception:
        pass
    return 'gpu'


# Differentiable FLA / causal-conv1d / Liger kernels for Colab A100 T2 compiler training
# (installed with --no-build-isolation --no-deps over the active torch/CUDA ABI when --install-kernels is passed).
PPLX_KERNEL_REQUIREMENTS = (
    'flash-linear-attention>=0.2.0',
    'causal-conv1d>=1.4.0',
    'liger-kernel>=0.5.0',
)


def install_pplx_kernels(venv_dir: Path, *, dry_run: bool = False) -> None:
    """Install prebuilt/no-build-isolation FLA, causal-conv1d, and Liger kernels into ``venv_dir`` and verify import."""
    python = str(Path(venv_dir) / 'bin' / 'python')
    _run([python, '-c',
          'import torch; print("torch:", torch.__version__, "cuda:", torch.version.cuda, '
          '"gpu:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu")'],
         dry_run=dry_run)
    _run([python, '-m', 'pip', 'install', '--no-build-isolation', '--no-deps', *PPLX_KERNEL_REQUIREMENTS],
         dry_run=dry_run)
    _run([python, '-c',
          'import fla, causal_conv1d; print("OK: fla =", getattr(fla, "__version__", "installed"), '
          '"causal_conv1d =", getattr(causal_conv1d, "__version__", "installed"))'],
         dry_run=dry_run)


def build_bootstrap_plan(
    *,
    tailscale_authkey: str,
    ssh_authorized_key: str,
    hostname: str = 'colab-g4',
    repo_url: str = DEFAULT_REPO_URL,
    commit: str = 'main',
    root: Path = DEFAULT_COLAB_ROOT,
    base_model: str = DEFAULT_BASE_MODEL,
    base_revision: str = DEFAULT_BASE_REVISION,
    ssh_port: int = 22,
    mode: str = 'gpu',
    install_kernels: bool = False,
) -> dict:
    """Return the structured step plan (inspectable and unit-testable without mutating the host; holds no secret)."""
    root = Path(root)
    repo_dir = root / 'natlang'
    is_tpu = mode == 'tpu'
    steps = [
        'install_tailscale_userspace',
        'join_tailnet',
        'configure_sshd',
        'clone_and_checkout_repo',
        'setup_python_venv',
    ]
    if not is_tpu and install_kernels:
        steps.append('install_pplx_kernels')
    if not is_tpu:
        steps.extend(['install_sglang_fork', 'install_node', 'build_ts_host'])
    steps.append('fetch_base_model')
    if not is_tpu:
        steps.append('start_mps')
    steps.append('probe_hardware_and_write_ready')
    return {
        'mode': mode,
        'install_kernels': bool(install_kernels and not is_tpu),
        'root': str(root),
        'repo_dir': str(repo_dir),
        'venv_dir': str(repo_dir / '.venv-neuralese'),
        'sglang_dir': str(root / 'sglang-natlang'),
        'sglang_venv': str(root / 'sglang-natlang-venv'),
        'node_dir': str(root / 'node'),
        'env_file': str(root / 'natlang-env.sh'),
        'base_dir': str(root / 'base-lfm3'),
        'tailscale_state_dir': str(root / 'tailscale'),
        'hostname': hostname,
        'repo_url': repo_url,
        'commit': commit,
        'base_model': base_model,
        'base_revision': base_revision,
        'ssh_port': int(ssh_port),
        'steps': steps,
    }


def probe_host_hardware() -> dict:
    """Probe GPU or TPU SKU, VRAM/HBM GiB, host RAM GiB, driver, and Tailscale IPv4."""
    info: dict = {
        'hostname': os.uname().nodename,
        'accelerator': 'cpu',
        'tailscale_ip': None,
        'gpu_name': None,
        'tpu_name': None,
        'vram_total_gib': None,
        'vram_free_gib': None,
        'hbm_total_gib': None,
        'driver_version': None,
        'compute_cap': None,
        'host_ram_total_gib': None,
        'host_ram_avail_gib': None,
    }
    try:
        ip = subprocess.check_output(['tailscale', 'ip', '-4'], text=True, stderr=subprocess.DEVNULL, timeout=10).strip()
        info['tailscale_ip'] = ip.splitlines()[0].strip() if ip else None
    except Exception:
        pass
    try:
        out = subprocess.check_output(
            ['nvidia-smi', '--query-gpu=name,memory.total,memory.free,driver_version,compute_cap',
             '--format=csv,noheader,nounits'],
            text=True, stderr=subprocess.DEVNULL, timeout=15,
        ).strip()
        if out:
            name, tot, free, drv, cap = [x.strip() for x in out.splitlines()[0].split(',')]
            info.update(
                accelerator='cuda',
                gpu_name=name,
                vram_total_gib=round(float(tot) / 1024.0, 2),
                vram_free_gib=round(float(free) / 1024.0, 2),
                driver_version=drv,
                compute_cap=cap,     # sizes the session's engines (execution_profile.colab_layout: FP8 needs >= 8.9)
            )
    except Exception:
        pass
    if info['accelerator'] != 'cuda':
        try:
            import torch
            acc = getattr(torch, 'accelerator', None)
            is_tpu = bool(acc is not None and acc.is_available()
                          and getattr(acc.current_accelerator(), 'type', None) == 'tpu')
            if is_tpu:
                info['accelerator'] = 'tpu'
                info['torch_version'] = torch.__version__
                if hasattr(acc, 'device_count'):
                    info['tpu_device_count'] = int(acc.device_count())
                # Detect v6e vs v5e from TPU_NAME / PCI / host RAM heuristic (v6e Colab has ~170 GiB RAM, v5e ~48 GiB).
                raw_tpu = (os.environ.get('TPU_ACCELERATOR_TYPE') or os.environ.get('TPU_NAME')
                           or os.environ.get('COLAB_TPU_TYPE') or '').upper()
                if 'V6E' in raw_tpu:
                    tpu_label, hbm = 'TPU v6e (V6E1)', 32.0
                elif 'V5E' in raw_tpu:
                    tpu_label, hbm = 'TPU v5e (V5E1)', 16.0
                else:
                    # Inspect PCI device IDs for Google TPU v6e (0x006f) vs v5e (0x0063) if readable.
                    pci = ''
                    try:
                        pci = subprocess.check_output(['lspci', '-nn'], text=True, stderr=subprocess.DEVNULL, timeout=5)
                    except Exception:
                        pass
                    if '1ae0:006f' in pci.lower():
                        tpu_label, hbm = 'TPU v6e (V6E1)', 32.0
                    elif '1ae0:0063' in pci.lower():
                        tpu_label, hbm = 'TPU v5e (V5E1)', 16.0
                    else:
                        tpu_label, hbm = 'TPU v5e (V5E1)', 16.0
                info.update(
                    tpu_name=tpu_label,
                    gpu_name=tpu_label,
                    hbm_total_gib=hbm,
                    vram_total_gib=hbm,
                    vram_free_gib=hbm,
                )
        except Exception:
            pass
    try:
        fields = dict(line.split(':', 1) for line in Path('/proc/meminfo').read_text().splitlines() if ':' in line)
        info['host_ram_total_gib'] = round(int(fields['MemTotal'].split()[0]) / 2**20, 2)
        info['host_ram_avail_gib'] = round(int(fields['MemAvailable'].split()[0]) / 2**20, 2)
    except Exception:
        pass
    return info


def bootstrap(
    *,
    tailscale_authkey: str,
    ssh_authorized_key: str,
    hostname: str = 'colab-g4',
    repo_url: str = DEFAULT_REPO_URL,
    commit: str = 'main',
    root: str | Path = DEFAULT_COLAB_ROOT,
    base_model: str = DEFAULT_BASE_MODEL,
    base_revision: str = DEFAULT_BASE_REVISION,
    ssh_port: int = 22,
    mode: str = 'auto',
    install_kernels: bool = False,
    dry_run: bool = False,
) -> dict:
    """Execute the complete Colab GPU or TPU bootstrap and return the ready manifest."""
    _SECRETS[:] = [tailscale_authkey, os.environ.get('HF_TOKEN', '')]
    started = time.time()
    effective_mode = mode if (dry_run and mode in ('gpu', 'tpu')) else (
        'gpu' if dry_run else detect_bootstrap_mode(mode)
    )
    plan = build_bootstrap_plan(tailscale_authkey=tailscale_authkey, ssh_authorized_key=ssh_authorized_key,
                                hostname=hostname, repo_url=repo_url, commit=commit, root=Path(root),
                                base_model=base_model, base_revision=base_revision, ssh_port=ssh_port,
                                mode=effective_mode, install_kernels=install_kernels)
    root_path, repo_dir = Path(plan['root']), Path(plan['repo_dir'])
    venv_dir, base_dir, ts_state = Path(plan['venv_dir']), Path(plan['base_dir']), Path(plan['tailscale_state_dir'])
    sglang_dir, sglang_venv, node_dir = Path(plan['sglang_dir']), Path(plan['sglang_venv']), Path(plan['node_dir'])
    if not dry_run:
        root_path.mkdir(parents=True, exist_ok=True)
        ts_state.mkdir(parents=True, exist_ok=True)

    # Tailscale only with an auth key: without one the DGX reaches the VM through `colab ssh --proxy-mode` as an
    # OpenSSH ProxyCommand (ssh, rsync and -L tunnels work through it; DECISIONS 2026-11-22 "Colab over colab ssh")
    if tailscale_authkey:
        # 1. Tailscale with userspace networking (Colab has no /dev/net/tun)
        _run('command -v tailscaled >/dev/null 2>&1 || curl -fsSL https://tailscale.com/install.sh | sh',
             shell=True, dry_run=dry_run)
        _run(tailscaled_start_command(ts_state, root_path), shell=True, dry_run=dry_run)

        # 2. Join the tailnet: the key goes as a file (never on a command line, in a log or an error message)
        key_file = ts_state / 'authkey'
        if not dry_run:
            key_file.touch(mode=0o600)
            key_file.write_text(tailscale_authkey.strip() + '\n')
        try:
            _run(['tailscale', f'--socket={ts_state / "tailscaled.sock"}', 'up', f'--auth-key=file:{key_file}',
                  f'--hostname={hostname}', '--ssh=false'], dry_run=dry_run)
        finally:
            if not dry_run:
                key_file.unlink(missing_ok=True)

    # sshd only with a key to authorize (colab ssh brings its own)
    if ssh_authorized_key:
        # 3. sshd with the authorized key
        _run('command -v sshd >/dev/null 2>&1 || (apt-get update -qq && apt-get install -y -qq openssh-server rsync)',
             shell=True, dry_run=dry_run)
        if not dry_run:
            ssh_dir = Path.home() / '.ssh'
            ssh_dir.mkdir(mode=0o700, exist_ok=True)
            auth_file = ssh_dir / 'authorized_keys'
            existing = auth_file.read_text() if auth_file.exists() else ''
            if ssh_authorized_key.strip() not in existing:
                auth_file.write_text((existing.rstrip('\n') + '\n' + ssh_authorized_key.strip() + '\n').lstrip('\n'))
            auth_file.chmod(0o600)
            Path('/run/sshd').mkdir(parents=True, exist_ok=True)
        _run(
            f'grep -q "^Port {ssh_port}$" /etc/ssh/sshd_config || echo "Port {ssh_port}" >> /etc/ssh/sshd_config; '
            'sed -i "s/^#*PermitRootLogin.*/PermitRootLogin prohibit-password/" /etc/ssh/sshd_config; '
            'sed -i "s/^#*PasswordAuthentication.*/PasswordAuthentication no/" /etc/ssh/sshd_config; '
            'pgrep -x sshd >/dev/null 2>&1 || /usr/sbin/sshd',
            shell=True, dry_run=dry_run,
        )

    # 4. The repository at the pinned commit
    if not dry_run and (repo_dir / '.git').is_dir():
        _run(['git', '-C', str(repo_dir), 'fetch', '-q', 'origin'], dry_run=dry_run)
    else:
        _run(['git', 'clone', '-q', repo_url, str(repo_dir)], dry_run=dry_run)
    _run(['git', '-C', str(repo_dir), 'checkout', '-q', '-f', commit], dry_run=dry_run)

    # 5. natlang's venv as on the DGX: the shared requirements list over Colab's CUDA torch; the repository is on
    #    PYTHONPATH (natlang-env.sh), not installed (training/neuralese is not a package)
    pip = str(venv_dir / 'bin' / 'pip')
    if dry_run or not (venv_dir / 'bin' / 'python').exists():
        # Colab's interpreter ships without ensurepip (python3 -m venv fails there): uv builds the venv with pip seeded
        _run([sys.executable, '-m', 'pip', 'install', '-q', 'uv'], dry_run=dry_run)
        _run([sys.executable, '-m', 'uv', 'venv', '-q', '--seed', '--system-site-packages', '-p', sys.executable,
              str(venv_dir)], dry_run=dry_run)
    _run([pip, 'install', '-q', '--upgrade', 'pip', 'uv'], dry_run=dry_run)
    if effective_mode == 'tpu':
        # Keep Colab's preinstalled native TorchTPU wheel untouched via --system-site-packages.
        _run([pip, 'install', '-q', *TPU_REQUIREMENTS], dry_run=dry_run)
        _run([pip, 'install', '-q', '--no-deps', *TPU_NO_DEPS_REQUIREMENTS], dry_run=dry_run)
        env_file = Path(plan['env_file'])
        if not dry_run:
            env_file.write_text(env_script(repo_dir, venv_dir, None, root_path, mode='tpu'))
        fork_commit = None
    else:
        _run([pip, 'install', '-q', '-r', str(repo_dir / 'training/neuralese/docker/requirements.txt'),
              'huggingface_hub', 'numpy'], dry_run=dry_run)
        if install_kernels:
            install_pplx_kernels(venv_dir, dry_run=dry_run)

        # 6. The SGLang fork (Liquid LFM3 support + natlang hooks) at its pinned commit, in its own venv, as on the DGX
        # a dry run reads the pin of the checkout it runs from (nothing is cloned)
        fork = json.loads(((Path(__file__).resolve().parents[2] if dry_run else repo_dir)
                           / 'training/neuralese/sglang-fork.json').read_text())
        fork_commit = fork['commit']
        shipped = sglang_dir / '.natlang-archive'   # the fork repository is private: the DGX ships `git archive COMMIT`
        if not dry_run and shipped.exists():
            if shipped.read_text().strip() != fork['commit']:
                raise RuntimeError(f'shipped SGLang fork is {shipped.read_text().strip()}, the pin wants {fork["commit"]}')
        else:
            if not dry_run and (sglang_dir / '.git').is_dir():
                _run(['git', '-C', str(sglang_dir), 'fetch', '-q', 'origin'], dry_run=dry_run)
            else:
                _run(['git', 'clone', '-q', fork['repository'], str(sglang_dir)], dry_run=dry_run)
            _run(['git', '-C', str(sglang_dir), 'checkout', '-q', '-f', fork['commit']], dry_run=dry_run)
        # uv's binary: the venv's own, else the one on PATH (Colab installs it system-wide, outside the venv)
        import shutil
        uv = [next((str(p) for p in (venv_dir / 'bin' / 'uv',) if p.exists()), None) or shutil.which('uv') or 'uv']
        if dry_run or not (sglang_venv / 'bin' / 'python').exists():
            _run([*uv, 'venv', '-q', '-p', '3.12', str(sglang_venv)], dry_run=dry_run)
        # the fork's Rust extensions (router, gateway) are not used by the single-engine actor and Colab has no cargo
        os.environ.setdefault('SGLANG_BUILD_RUST_EXTS', 'none')
        pins = [f'{name.replace("_", "-")}=={version}' for name, version in (fork.get('dependency_pins') or {}).items()
                if not name.startswith('changed') and re.match(r'^[\d.]+$', str(version))]
        _run([*uv, 'pip', 'install', '-q', '-p', str(sglang_venv / 'bin' / 'python'), '-e', str(sglang_dir / 'python'), *pins,
              '--extra-index-url', 'https://download.pytorch.org/whl/cu130', '--index-strategy', 'unsafe-best-match'],
             dry_run=dry_run)

        # 7. Node >= 22.13 (ts-host); Colab ships an older one
        node_bin = node_dir / 'bin'
        have = _run('node --version 2>/dev/null || true', shell=True, dry_run=dry_run, check=False)
        if dry_run or not node_ok(have):
            arch = {'x86_64': 'x64', 'aarch64': 'arm64'}.get(os.uname().machine, 'x64')
            tarball = f'node-v{NODE_VERSION}-linux-{arch}'
            _run(f'mkdir -p {shlex.quote(str(node_dir))} && curl -fsSL https://nodejs.org/dist/v{NODE_VERSION}/{tarball}.tar.xz '
                 f'| tar -xJ -C {shlex.quote(str(node_dir))} --strip-components=1', shell=True, dry_run=dry_run)
        else:
            node_bin = Path(_run('dirname "$(command -v node)"', shell=True).strip())
        env_file = Path(plan['env_file'])
        if not dry_run:
            env_file.write_text(env_script(repo_dir, venv_dir, node_bin, root_path, mode='gpu'))
        node_env = {**os.environ, 'PATH': f'{node_bin}:{os.environ.get("PATH", "")}'}
        _run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=str(repo_dir / 'ts-host'), dry_run=dry_run, env=node_env)
        _run(['npm', 'run', 'build:node'], cwd=str(repo_dir / 'ts-host'), dry_run=dry_run, env=node_env)

    # 8. The base model (LiquidAI/LFM3-1.7B is not gated; HF_TOKEN from the environment is used when set)
    fetch_code = ('import os; from huggingface_hub import snapshot_download; '
                  f'snapshot_download({base_model!r}, revision={base_revision!r}, local_dir={str(base_dir)!r}, '
                  "token=os.environ.get('HF_TOKEN') or None)")
    _run([str(venv_dir / 'bin' / 'python'), '-c', fetch_code], dry_run=dry_run,
         env={k: v for k, v in os.environ.items() if k != 'HF_HUB_OFFLINE'})

    if effective_mode != 'tpu':
        # 9. CUDA MPS: the SFT learner and a capped actor share the GPU (async-train §1)
        _run(f'mkdir -p {shlex.quote(str(root_path / "mps/pipe"))} {shlex.quote(str(root_path / "mps/log"))} && '
             f'export CUDA_MPS_PIPE_DIRECTORY={shlex.quote(str(root_path / "mps/pipe"))} '
             f'CUDA_MPS_LOG_DIRECTORY={shlex.quote(str(root_path / "mps/log"))} && '
             '(pgrep -x nvidia-cuda-mps-control >/dev/null 2>&1 || nvidia-cuda-mps-control -d)', shell=True, dry_run=dry_run)

    # 10. Probe hardware and write the ready manifest
    hw = probe_host_hardware() if not dry_run else {'dry_run': True, 'accelerator': effective_mode}
    ready = {
        'schema': 'natlang.colab-ready/1',
        'ready': True,
        'mode': effective_mode,
        'dry_run': dry_run,
        'elapsed_seconds': round(time.time() - started, 1),
        'plan': plan,
        'sglang_fork_commit': fork_commit,
        'hardware': hw,
    }
    if not dry_run:
        (root_path / 'colab-ready.json').write_text(json.dumps(ready, indent=1, sort_keys=True) + '\n')
    _log('ready', hostname=hostname, tailscale_ip=hw.get('tailscale_ip'), gpu=hw.get('gpu_name'),
         vram_gib=hw.get('vram_total_gib'), host_ram_gib=hw.get('host_ram_total_gib'))
    return ready


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--hostname', default='colab-g4')
    parser.add_argument('--repo-url', default=DEFAULT_REPO_URL)
    parser.add_argument('--commit', default='main')
    parser.add_argument('--root', type=Path, default=DEFAULT_COLAB_ROOT)
    parser.add_argument('--base-model', default=DEFAULT_BASE_MODEL)
    parser.add_argument('--base-revision', default=DEFAULT_BASE_REVISION)
    parser.add_argument('--ssh-port', type=int, default=22)
    parser.add_argument('--mode', choices=('auto', 'gpu', 'tpu'), default='auto',
                        help='auto (default) detects TorchTPU vs CUDA; tpu skips SGLang/Node/MPS')
    parser.add_argument('--install-kernels', action='store_true',
                        help='install differentiable FLA / causal-conv1d / Liger kernels into .venv-neuralese (GPU only)')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args(argv)
    # secrets come from the environment only: a command-line flag would show in ps and in shell history
    authkey, ssh_key = os.environ.get('TAILSCALE_AUTHKEY', ''), os.environ.get('SSH_AUTHORIZED_KEY', '')
    if not args.dry_run and bool(authkey) != bool(ssh_key):
        raise SystemExit('set both TAILSCALE_AUTHKEY and SSH_AUTHORIZED_KEY (tailnet access), or neither (colab ssh)')
    try:
        ready = bootstrap(tailscale_authkey=authkey, ssh_authorized_key=ssh_key, hostname=args.hostname,
                          repo_url=args.repo_url, commit=args.commit, root=args.root, base_model=args.base_model,
                          base_revision=args.base_revision, ssh_port=args.ssh_port, mode=args.mode,
                          install_kernels=args.install_kernels, dry_run=args.dry_run)
    except RuntimeError as error:
        raise SystemExit(redact(str(error)))
    print(json.dumps(ready, indent=1, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())
