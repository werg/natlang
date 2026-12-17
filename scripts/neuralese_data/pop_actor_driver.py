#!/usr/bin/env python3
"""Pop side of the Pop rollout actor (scripts/neuralese_data/pop_rl_actor.py): serve one checkpoint view from a container.

    pop_actor_driver.py JOB.json

The job (written by pop_rl_actor.py start) names an exact actor transport (model-only view of a full training
checkpoint). The container serves it with serve_native_checkpoint.py bound to ``job['host']``, binding
``--actor-export-format`` (a learner guards the cross-device engine mismatch), and stays until it exits or the unit is
stopped. Stdlib only (Pop's host Python is 3.10).
"""
import hashlib
import json
import os
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path


def digest(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def main(job_path):
    job = json.loads(Path(job_path).read_text())
    runtime, base = Path(job['runtime']), Path(job['base'])
    stage, work = Path(job['stage']), Path(job['work'])
    work.mkdir(parents=True, exist_ok=True)
    checkpoint = stage / job['view']
    transport = job.get('transport')
    if transport:
        manifest_path = stage / transport['name']
        if digest(manifest_path) != transport['sha256']:
            raise RuntimeError('transport receipt differs')
        manifest = json.loads(manifest_path.read_text())
        if manifest['source']['sha256'] != job['source_sha256'] or manifest['scope'] != transport['scope']:
            raise RuntimeError('transport binds another source or scope')
        if digest(stage / transport['view_receipt_name']) != transport['view_receipt_sha256']:
            raise RuntimeError('transport view receipt differs')
    free = os.statvfs(work).f_bavail * os.statvfs(work).f_frsize
    if free < job['min_free_bytes']:
        raise RuntimeError(f'insufficient Pop scratch headroom: {free} bytes free')
    if digest(checkpoint) != job['view_sha256']:
        raise RuntimeError('actor bytes differ from their binding')
    gpu = subprocess.check_output(['nvidia-smi', '--query-compute-apps=pid', '--format=csv,noheader'], text=True).strip()
    if gpu:
        raise RuntimeError('Pop GPU already has a compute consumer: ' + gpu)
    if subprocess.check_output(['docker', 'ps', '-q'], text=True).strip():
        raise RuntimeError('another container is running on Pop')
    if job.get('engine') == 'sglang':
        return serve_sglang(job, checkpoint, transport, stage, work)
    name, port, image = job['name'], job['port'], job['image']
    server_args = ['serve_native_checkpoint.py', '--checkpoint', '/checkpoint.pt', '--checkpoint-sha256', job['view_sha256']]
    if transport:
        server_args += ['--transport-receipt', '/transport/' + transport['name'],
                        '--transport-receipt-sha256', transport['sha256'],
                        '--transport-view-receipt', '/transport/' + transport['view_receipt_name'],
                        '--transport-view-receipt-sha256', transport['view_receipt_sha256'],
                        '--transport-scope', transport['scope'], '--training-source-sha256', job['source_sha256']]
    host = job.get('host', '127.0.0.1')
    server_args += ['--actor-export-format', job['actor_export_format']]
    server_args += ['--base', '/base', '--device', 'cuda', '--host', host, '--port', str(port),
                    '--prefill-tokens', '512', '--prefix-block', '512', '--prefix-cache-gb', '.25', '--threads', '2',
                    '--store-dir', '/work/store', '--prompt-rendering', 'full']
    # 512-token chunks: each chunk attends over the whole context, and at 2048 long RL episodes still OOMed the 8 GB GPU
    # after the .96 fraction (w5 round 0: 3 of ~20 Pop episodes, 7.16 GiB allocated by PyTorch).
    bootstrap = ("import torch,runpy,sys;torch.cuda.set_per_process_memory_fraction(.96);sys.argv=" + repr(server_args)
                 + ";runpy.run_path('/repo/scripts/neuralese_data/serve_native_checkpoint.py',run_name='__main__')")
    lease = stage / f'{name}.consumer.json'
    lease.write_text(json.dumps({'role': 'rl-rollout-actor', 'checkpoint_sha256': job['source_sha256'],
                                 'consumer': name, 'started': time.time(),
                                 'release': 'after actual container shutdown; no training admission'}) + '\n')
    memory = job.get('memory', '5g')   # the RL actor measured at most 2.8 GiB of host memory (Pop is short of RAM)
    cmd = ['docker', 'run', '-d', '--name', name, '--gpus', 'all', '--network', 'host', '--cpus', '3', '--memory', memory,
           '--memory-swap', memory, '--read-only', '--tmpfs', '/tmp:rw,size=1g', '--log-opt', 'max-size=10m',
           '--log-opt', 'max-file=2', '-v', f'{runtime}:/repo:ro', '-v', f'{base}:/base:ro',
           '-v', f'{checkpoint}:/checkpoint.pt:ro', '-v', f'{stage}:/transport:ro',
           '-v', f'{work}:/work', '-v', '/usr/bin/node:/usr/bin/node:ro']
    env = {'PYTHONPATH': '/repo/training/neuralese:/repo', 'PYTHONDONTWRITEBYTECODE': '1', 'NATLANG_REPO': '/repo',
           'NATLANG_BF16_REDUCTION': 'fp32-accumulate', 'NATLANG_NATIVE_COMPILE': '0', 'HF_HUB_OFFLINE': '1',
           'TRANSFORMERS_OFFLINE': '1', 'HF_HOME': '/work/hf', 'HF_MODULES_CACHE': '/work/hf/modules',
           'TRITON_CACHE_DIR': '/work/triton', 'TORCHINDUCTOR_CACHE_DIR': '/work/inductor', 'CUDA_CACHE_PATH': '/work/cuda',
           'NATLANG_HASH_CACHE': '/work/hash-cache.jsonl', 'PYTHONUNBUFFERED': '1',
           # The actor is the GPU's only compute user; at .90 with a fragmented caching allocator long episodes
           # OOMed (w4-w5: 26 of 80 round-0 Pop episodes, 418 MiB reserved-unallocated, ~650 MiB physically free).
           'PYTORCH_CUDA_ALLOC_CONF': 'expandable_segments:True',
           # The mounted checkout is the code that serves: its commit is recorded in the actor receipt (code_provenance).
           'NATLANG_CODE_COMMIT': (job.get('code') or {}).get('git_commit') or '',
           'NATLANG_CODE_DIRTY': '1' if (job.get('code') or {}).get('dirty') else '0'}
    for key, value in env.items():
        cmd += ['-e', f'{key}={value}']
    cmd += [image, 'python', '-c', bootstrap]
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))   # the finally clause below stops and removes the container
    try:
        container = subprocess.check_output(cmd, text=True, timeout=60).strip()
        (work / 'launch.json').write_text(json.dumps({
            'container_id': container, 'step': job['step'], 'checkpoint_sha256': job['source_sha256'],
            'arm': job['arm'], 'code_commit': (job.get('code') or {}).get('git_commit'),
            'image_id': subprocess.check_output(['docker', 'image', 'inspect', image, '--format', '{{.Id}}'], text=True).strip(),
            'mode': job.get('mode', 'rl-actor'), 'transport_sha256': (transport or {}).get('sha256'),
            'inference_view_sha256': job['view_sha256'], 'driver_sha256': digest(__file__)},
            indent=2) + '\n')
        for _ in range(450):
            if subprocess.check_output(['docker', 'inspect', '-f', '{{.State.Running}}', name], text=True).strip() != 'true':
                raise RuntimeError('actor exited before readiness')
            try:
                with urllib.request.urlopen(f'http://{host}:{port}/v1/neuralese/info', timeout=2) as f:
                    info = json.load(f)
                if info['native_state']['checkpoint_sha256'] != job['source_sha256'] or info['prompt_rendering'] != 'full':
                    raise RuntimeError('actor serves another identity: ' + info['native_state']['checkpoint_sha256'])
                (work / 'actor-info.json').write_text(json.dumps(info, indent=2) + '\n')
                break
            except RuntimeError:
                raise
            except Exception:
                time.sleep(2)
        else:
            raise RuntimeError('actor readiness deadline')
        print(json.dumps({'step': job['step'], 'arm': job['arm'], 'state': 'actor ready'}), flush=True)
        (work / 'actor-ready.json').write_text(json.dumps({'container': name, 'host': host, 'port': port,
                                                           'source_sha256': job['source_sha256'], 'at': time.time()}) + '\n')
        # The actor serves until the caller's stop (pop_rl_actor.py stop) stops this unit (SIGTERM).
        subprocess.run(['docker', 'wait', name], check=False)
    finally:
        log = subprocess.run(['docker', 'logs', name], text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        (work / 'actor.log').write_text(log.stdout)
        subprocess.run(['docker', 'stop', '--time', '15', name], check=False, timeout=60)
        inspect = subprocess.run(['docker', 'inspect', '-f', '{{.State.Running}}', name], text=True, capture_output=True)
        if inspect.returncode == 0 and inspect.stdout.strip() == 'false':
            lease.unlink(missing_ok=True)
            subprocess.run(['docker', 'rm', name], check=True)


def transport_args(job, transport, stage, checkpoint):
    args = ['--checkpoint', str(checkpoint), '--checkpoint-sha256', job['view_sha256']]
    if transport:
        args += ['--transport-receipt', str(stage / transport['name']), '--transport-receipt-sha256', transport['sha256'],
                 '--transport-view-receipt', str(stage / transport['view_receipt_name']),
                 '--transport-view-receipt-sha256', transport['view_receipt_sha256'],
                 '--transport-scope', transport['scope'], '--training-source-sha256', job['source_sha256']]
    return args


def adapter_args(job):
    """SGLang adapter slots: configurable resident slots (``job['adapter_slots']`` or ``NATLANG_POP_ADAPTER_SLOTS``,
    default 0 for plain RL rollout actors and >=1 when dynamic or static adapters are served). When ``job['adapter_release']``
    is set (a `tune.build` output on Pop, `serve_native_checkpoint.py --adapter-release`), at least 1 resident slot is
    reserved at the stack's packed rank (``slot_rank``) so adapted turns run on SGLang and never on the CPU front."""
    import os
    release = job.get('adapter_release')
    req_slots = job.get('adapter_slots')
    if req_slots is None:
        env_slots = os.environ.get('NATLANG_POP_ADAPTER_SLOTS')
        req_slots = int(env_slots) if env_slots and env_slots.strip() else (1 if release else 0)
    slots = max(int(req_slots), 1 if release else 0)
    if not release:
        if slots <= 0:
            return ['--sglang-adapter-slots', '0']
        args = ['--sglang-adapter-slots', str(slots)]
        if job.get('adapter_rank'):
            args += ['--sglang-adapter-rank', str(job['adapter_rank'])]
        if job.get('shared_basis'):
            args += ['--sglang-shared-basis', str(job['shared_basis']),
                     '--sglang-shared-basis-slots', str(job.get('shared_basis_slots', slots))]
        return args
    return ['--adapter-release', release['path'], '--adapter-scale', str(release.get('scale', 1.0)),
            '--sglang-adapter-slots', str(slots),
            *(['--sglang-adapter-rank', str(release['slot_rank'])] if release.get('slot_rank') else [])]


def weight_args(sglang):
    """``--sglang-weight-dtype`` (and ``--sglang-overlap-schedule``) of a job whose settings name one (``pop_rl_actor.pop_sglang(weight_dtype='fp8')``:
    collection actors). Without it the engine served BF16 while the export format attested ``-w-fp8``."""
    dtype = sglang.get('weight_dtype')
    return (['--sglang-weight-dtype', dtype] if dtype else []) + \
        (['--sglang-overlap-schedule'] if sglang.get('overlap_schedule') else [])


def serve_sglang(job, checkpoint, transport, stage, work):
    """The DGX actor's own serving path on Pop's GPU: serve_native_checkpoint.py --engine sglang, run on the host (no
    container) from the fork's venv (~/.local/share/natlang/sglang-natlang-venv, the path training/neuralese/
    sglang-fork.json names), which also runs the front. The front loads the view on the CPU only to export the
    SGLang weights (cached by SHA under the work dir) and releases it; the 8 GB GPU holds SGLang alone."""
    runtime, host, port = Path(job['runtime']), job.get('host', '127.0.0.1'), job['port']
    # The container actor writes its store and caches as root; the host process keeps its own under work/host.
    work = work / 'host'
    work.mkdir(exist_ok=True)
    fork = json.loads((runtime / 'training/neuralese/sglang-fork.json').read_text())
    python = os.path.expanduser(fork['python'])
    sglang = job.get('sglang') or {}
    sglang_port = int(sglang.get('port', port + 1000))
    rebind_state_file = work / 'rebound-policy.json'
    command = [python, str(runtime / 'scripts/neuralese_data/serve_native_checkpoint.py'),
               *transport_args(job, transport, stage, checkpoint),
               '--actor-export-format', job['actor_export_format'], '--base', job['base'], '--device', 'cpu',
               '--host', host, '--port', str(port), '--threads', '2', '--store-dir', str(work / 'store'),
               '--prompt-rendering', 'full', '--engine', 'sglang', '--sglang-projection', 'vendor',
               '--sglang-port', str(sglang_port),
               '--sglang-mem-fraction', str(sglang.get('mem_fraction', 0.8)),
               '--sglang-max-running', str(sglang.get('max_running', 10)),
               '--sglang-max-total-tokens', str(sglang.get('max_total_tokens', 131072)),
               '--sglang-kv-cache-dtype', sglang.get('kv_cache_dtype', 'auto'),
               *weight_args(sglang), *adapter_args(job), '--hf-export-dir', str(work / 'sglang-hf' / job['source_sha256'][:16]),
               *sglang.get('extra', [])]
    # FlashInfer JIT-compiles kernels with nvcc: Pop has no system CUDA toolkit, the venv's nvidia-cuda-nvcc wheel is it.
    cuda = '/usr/local/cuda'
    if not Path(cuda, 'bin', 'nvcc').exists():
        cuda = str(next(Path(python).parent.parent.glob('lib/python3*/site-packages/nvidia/cu13')))
        # JIT kernels link `-L$CUDA_HOME/lib64 -lcudart`; the wheel ships lib/libcudart.so.13 only, and the linker then
        # found Ubuntu's CUDA 11 libcudart: a second runtime whose launches fail with "invalid resource handle".
        if not Path(cuda, 'lib64').exists():
            Path(cuda, 'lib64').symlink_to('lib')
        if not Path(cuda, 'lib', 'libcudart.so').exists():
            Path(cuda, 'lib', 'libcudart.so').symlink_to('libcudart.so.13')
    env = {**os.environ, 'PYTHONPATH': f'{runtime}/training/neuralese:{runtime}', 'PYTHONDONTWRITEBYTECODE': '1',
           'NATLANG_REPO': str(runtime), 'NATLANG_BF16_REDUCTION': 'fp32-accumulate', 'HF_HUB_OFFLINE': '1',
           'TRANSFORMERS_OFFLINE': '1', 'HF_HOME': str(work / 'hf'), 'TRITON_CACHE_DIR': str(work / 'triton'),
           'FLASHINFER_WORKSPACE_BASE': str(work / 'flashinfer'), 'NATLANG_HASH_CACHE': str(work / 'hash-cache.jsonl'),
           'NATLANG_REBIND_STATE_FILE': str(rebind_state_file),
           'PYTHONUNBUFFERED': '1', 'CUDA_HOME': cuda, 'PATH': f'{Path(python).parent}:{cuda}/bin:' + os.environ.get('PATH', ''),
           'NATLANG_CODE_COMMIT': (job.get('code') or {}).get('git_commit') or '',
           'NATLANG_CODE_DIRTY': '1' if (job.get('code') or {}).get('dirty') else '0'}
    # The input logprobs of a Neuralese capture or score request ran the whole span's fp32 logits at once (SGLang's
    # default 2048-row chunks: 860 rows x 128k vocab = 420 MiB) and OOMed the 8 GB GPU's 0.87 GB of headroom
    # (2026-11-12 18:08 and 11-13 02:49, both while writing a capture). 256 rows: about 130 MiB.
    env.setdefault('SGLANG_LOGPROB_CHUNK_SIZE', '256')
    # The scheduler's host cache of imported state files (fork NatlangImport, 4 GiB by default) on Pop's 14 GB host, where
    # the actor unit has 10.5 GB: an evicted file is read again from the page cache (fork 1839b5071).
    env.setdefault('NATLANG_IMPORT_CACHE_GB', '0.5')
    lease = stage / f"{job['name']}.consumer.json"
    lease.write_text(json.dumps({'role': 'rl-rollout-actor', 'checkpoint_sha256': job['source_sha256'],
                                 'consumer': job['name'], 'started': time.time(), 'engine': 'sglang',
                                 'release': 'after the actor process exits; no training admission'}) + '\n')
    current = {}

    def stop(*_):
        process = current.get('process')
        if process is not None and process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=90)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
        lease.unlink(missing_ok=True)
        sys.exit(current.get('exit', 0))
    signal.signal(signal.SIGTERM, stop)
    # The actor serves until the unit is stopped: an engine that dies (a CUDA OOM kills the front with exit 70) is
    # relaunched, so collectors see a minute's outage instead of a dead endpoint. One that dies again within 10 minutes
    # of readiness three times in a row is broken: the unit fails with its exit code. Output: work/host/actor.log.
    quick_deaths = 0
    try:
        while True:
            log = (work / 'actor.log').open('ab')
            process = current['process'] = subprocess.Popen(command, cwd=str(work), env=env, stdout=log,
                                                            stderr=subprocess.STDOUT, start_new_session=True)
            log.close()
            (work / 'launch.json').write_text(json.dumps({
                'pid': process.pid, 'engine': 'sglang', 'command': command, 'step': job['step'],
                'checkpoint_sha256': job['source_sha256'], 'arm': job['arm'],
                'code_commit': (job.get('code') or {}).get('git_commit'), 'mode': job.get('mode', 'rl-actor'),
                'transport_sha256': (transport or {}).get('sha256'), 'inference_view_sha256': job['view_sha256'],
                'driver_sha256': digest(__file__), 'started': time.time()}, indent=2) + '\n')
            while True:
                if process.poll() is not None:
                    current['exit'] = 1
                    raise RuntimeError(f'actor exited with {process.returncode} before readiness (see {work}/actor.log)')
                try:
                    with urllib.request.urlopen(f'http://{host}:{port}/v1/neuralese/info', timeout=2) as f:
                        info = json.load(f)
                    if info['native_state']['checkpoint_sha256'] != job['source_sha256'] or info['prompt_rendering'] != 'full':
                        current['exit'] = 1
                        raise RuntimeError('actor serves another identity: ' + info['native_state']['checkpoint_sha256'])
                    restored = reapply_rebound_policy(host, port, sglang_port, rebind_state_file, info)
                    if restored is not None:
                        info, rebind_state = restored
                        print(json.dumps({
                            'step': job['step'], 'arm': job['arm'], 'state': 'rebound policy restored after relaunch',
                            'policy_id': rebind_state['policy_id'], 'version': rebind_state.get('version'),
                            'export_dir': rebind_state['export_dir'], 'pid': process.pid,
                        }), flush=True)
                    (work / 'actor-info.json').write_text(json.dumps(info, indent=2) + '\n')
                    break
                except RuntimeError:
                    raise
                except Exception:
                    time.sleep(3)
            ready = time.time()
            print(json.dumps({'step': job['step'], 'arm': job['arm'], 'state': 'actor ready', 'engine': 'sglang',
                              'pid': process.pid}), flush=True)
            (work / 'actor-ready.json').write_text(json.dumps({'pid': process.pid, 'host': host, 'port': port, 'engine': 'sglang',
                                                               'source_sha256': job['source_sha256'], 'at': ready}) + '\n')
            process.wait()
            quick_deaths = quick_deaths + 1 if time.time() - ready < 600 else 1
            print(json.dumps({'state': 'actor exited', 'returncode': process.returncode, 'pid': process.pid,
                              'served_seconds': round(time.time() - ready), 'log': str(work / 'actor.log'),
                              'crash': keep_crash_tail(work), 'action': 'fail' if quick_deaths >= 3 else 'relaunch'}),
                  flush=True)
            if quick_deaths >= 3:
                current['exit'] = 1
                break
            time.sleep(10)   # the dead engine's GPU memory returns to the driver
    finally:
        stop()

def _json_request(url, payload=None, timeout=120):
    data = None if payload is None else json.dumps(payload).encode('utf-8')
    headers = {'Content-Type': 'application/json'} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method='POST' if data is not None else 'GET')
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode('utf-8')
    return json.loads(raw) if raw.strip() else {}


def reapply_rebound_policy(host, port, sglang_port, state_file, start_info, timeout=300):
    """After a crash-relaunch of ``serve_native_checkpoint.py``, re-apply the last in-place rebound policy stored in
    ``state_file`` so an SGLang crash never silently reverts a standing RL actor back to its start checkpoint.
    Returns ``(updated_info, state)`` when restored, or ``None`` when no distinct rebound export exists on disk."""
    path = Path(state_file)
    if not path.is_file():
        return None
    try:
        state = json.loads(path.read_text(encoding='utf-8'))
    except Exception:
        return None
    policy_id = state.get('policy_id')
    export_dir = state.get('export_dir')
    version = state.get('version')
    if not policy_id or not export_dir or not (Path(export_dir) / 'model.safetensors').is_file():
        return None
    current_policy = (start_info.get('native_state') or {}).get('checkpoint_sha256')
    if policy_id == current_policy:
        return None
    front_url = f'http://{host}:{port}'
    sglang_url = f'http://127.0.0.1:{sglang_port}'
    _json_request(f'{sglang_url}/pause_generation', {'mode': 'retract'}, timeout=timeout)
    weights_updated = False
    restored_ok = False
    try:
        upd = _json_request(
            f'{sglang_url}/update_weights_from_disk',
            {'model_path': str(export_dir), 'flush_cache': True,
             'weight_version': str(version) if version is not None else 'rebound'},
            timeout=timeout,
        )
        if not upd.get('success', False):
            raise RuntimeError(f'relaunch update_weights_from_disk failed: {json.dumps(upd)[:400]}')
        weights_updated = True
        rebind_body = {'policy_id': policy_id, 'version': version, 'export_dir': str(export_dir)}
        for key in ('weights_sha256', 'weights_path', 'checkpoint_path', 'tensor_identity'):
            if state.get(key) is not None:
                rebind_body[key] = state[key]
        _json_request(f'{front_url}/v1/neuralese/rebind-policy', rebind_body, timeout=timeout)
        info = _json_request(f'{front_url}/v1/neuralese/info', None, timeout=min(timeout, 120))
        served_policy = (info.get('native_state') or {}).get('checkpoint_sha256')
        if served_policy != policy_id:
            raise RuntimeError(f'relaunch rebind policy mismatch: served {served_policy}, expected {policy_id}')
        restored_ok = True
        return info, state
    finally:
        if not weights_updated or restored_ok:
            _json_request(f'{sglang_url}/continue_generation', {}, timeout=min(timeout, 120))


def keep_crash_tail(work, lines=400):
    """Copy the tail of a dead engine's ``actor.log`` to ``<eval root>/actor-crashes/<actor>-<time>.log``, which
    outlives the actor's work directory (removed when the actor is stopped: the cause of the two aei1 held engine deaths
    on 2026-11-24 went with it), and return its path and last error line for the driver's journal."""
    try:
        tail = (work / 'actor.log').read_bytes()[-512 * 1024:].decode('utf-8', 'replace').splitlines()[-lines:]
        keep = work.parent / 'actor-crashes' / f'{work.name}-{int(time.time())}.log'
        keep.parent.mkdir(exist_ok=True)
        keep.write_text('\n'.join(tail) + '\n')
        errors = [line for line in tail if 'Error' in line or 'error:' in line]
        return {'path': str(keep), 'last_error': errors[-1][-400:] if errors else None}
    except OSError as error:
        return {'error': repr(error)[:200]}


if __name__ == '__main__':
    main(sys.argv[1])
