#!/usr/bin/env python3
"""Shared memory ledger for jobs on the DGX's unified memory.

On the GB10 CUDA allocations come from the same 121 GB as everything else, systemd's MemoryMax does not see
them, and the kernel's OOM killer ranks processes by resident pages, which leave CUDA memory out. A single
experiment can therefore take the teacher campaign or the vLLM server down with it. This tool makes every
heavy job declare a budget and enforces it from outside the job:

  run      admit a job against the ledger and launch it as a user unit: kill priority by class
           (experiment/collection/service), MemoryMax on host memory, NATLANG_CUDA_MEMORY_GB for the job's own
           CUDA cap. Refuses (or with --wait, waits) while the start would leave less than the reserve free.
  adopt    register a unit started before the ledger and raise its kill priority.
  release-cache  drop clean page cache of large files under the data roots. On the GB10 a CUDA allocation can only
           use MemFree: page cache is counted as available but is not reclaimed for the GPU, so stale cache of
           read-once checkpoints and corpora makes model loads fail with "CUDA error: out of memory" while
           MemAvailable looks ample. The GB10 guard and admitted high-priority GB10 runs call it when MemFree is
           short. Linux reclaims cache on demand for host allocations and discrete CUDA devices use separate VRAM.
  resize   yield: lower a running claim to its measured use while the unit shrinks in place for a waiting job (the
           elastic DGX collection gives up slots to round preparation instead of being preempted); restore: undo.
  status   claims with measured use (cgroup memory plus each process's CUDA memory from nvidia-smi).
  guard    loop: under memory pressure (available below twice the floor) stop the unit most over its budget,
           and below the floor the lowest-priority admitted unit; without pressure an over-budget unit keeps
           running and its budget is raised to what it uses. Admission learns each job family's measured peak. Only units admitted through this ledger are ever stopped.

OVERSUBSCRIPTION AND PRIORITIES (owner 2026-10-11). Admission is by real headroom: MemAvailable (which already excludes what
running jobs use) minus what running claims still reserve, minus the job's budget, must leave the reserve. The sum of
claims may exceed the machine. A running claim reserves its unspent budget in full while it ramps up (RAMP_SECONDS) or
when it is fixed (`--fixed-claim`, alias `--hold-budget`: late spikes such as the first eval or a checkpoint write),
half of it for a GPU unit (CUDA bursts can reach the floor before the guard reacts; CUDA use is nvidia-smi per pid and
counts in the unit's `used`, with its cgroup and attached docker container), a quarter for a CPU unit.
Priority (`--priority high|medium|low`; default medium, services high): training and GPU end-to-end runs high, smokes
and evals medium, data generation, rendering, check-main and other CPU jobs low. It sets (1) the order of the shared
waiting queue (higher first, then earlier; only the head is admitted), (2) the kernel OOM score of the unit (high 200,
medium 600, low 900: user units cannot go below the user manager's own 100, and with no systemd-oomd the kernel is the
instant safety net), (3) the guard's victim order under pressure (lowest priority first; a unit over its own budget
goes first), and (4) preemption: when the head of the queue does not fit, the guard gracefully stops the lowest-priority
resumable units until it does. Others backfill behind the head only when that cannot delay it (conservative backfill,
may_backfill): its start leaves the head's whole need free, or, while the head is blocked even with preemption, the
head may preempt it (resumable, lower priority) or it fits within a quarter of the head's remaining shortfall
(NATLANG_LEDGER_BACKFILL=legacy: any resumable job behind a blocked head). A backfilled unit is not preempted for that
same head within BACKFILL_HOLD (no backfill/preemption livelock); `status` marks backfilled claims. Units are resumable by default (tests, checks and data jobs are rerunnable; `--no-resumable` only for long non-checkpointed jobs; services and adopted units are protected); a
stopped resumable unit (preemption or pressure, including a measured overshoot) re-enters the queue with the spec it was
launched from and the guard relaunches it when room returns. `status` lists claims with priority, budget, use and
reservation, and the queue with the units that would be preempted for each entry and the non-preemptible units blocking it (`blocked_by`). Claims are measured outside the allocator lock and the measurement is shared for USAGE_TTL seconds (shared_usage). A stopped unit's docker containers (named by the command, `run --container`, a `docker run --name` client in its cgroup, or the unit name) are stopped by name too, and a requeued unit is not relaunched while one still runs. The guard's kill threshold is still
the original budget.
"""
import argparse
import contextlib
import shutil
import fcntl
import functools
import mmap
import json
import re
import os
import signal
import shlex
import subprocess
import sys
import time

# The lightweight local profile reader is shared with deployment roots and imports no model code.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.realpath(__file__))), 'training', 'neuralese'))
from natlang_neuralese.common.paths import machine_profile  # noqa: E402

STATE = os.path.expanduser(os.environ.get('NATLANG_MEMORY_LEDGER', '~/.local/state/natlang/memory-ledger.json'))
# Higher is killed first by the kernel. Unprivileged units can only raise their score, so protection of the
# campaign and the vLLM server (score 0) comes from every admitted job ranking above them.
CLASSES = {'experiment': 900, 'collection': 600, 'service': 300}
GIB = 2**30
# Oversubscription (owner 2026-10-11): admission is by real headroom (MemAvailable already excludes what running jobs use),
# not by the sum of claims. A running claim reserves only part of its unspent budget: all of it while ramping up or when
# fixed (``--fixed-claim``), half for a GPU unit (CUDA allocations come in bursts and can reach the floor before the guard
# reacts), a quarter for a CPU unit. Priorities decide who waits, who is preempted and who the guard stops first.
RAMP_SECONDS = 300
RESERVE_FRACTION = {'gpu': 0.5, 'cpu': 0.25}
PRIORITIES = {'low': 1, 'medium': 2, 'high': 3}
PRIORITY_NAMES = {v: k for k, v in PRIORITIES.items()}
# Kernel OOM score adjust by priority: the safety net when memory really runs out faster than the guard polls.
PRIORITY_OOM = {'high': 200, 'medium': 600, 'low': 900}
DEFAULT_PRIORITY = {'experiment': 'medium', 'collection': 'medium', 'service': 'high'}
WAITER_TTL = 90  # a waiting `run` refreshes its queue entry every RUN_POLL_SECONDS; older entries are abandoned
REQUEUE_DELAY = 120  # seconds after a preemption/pressure stop before the unit may be relaunched
REQUEUE_DELAY_MAX = 3600  # a unit stopped again soon after its relaunch waits twice as long each time, up to this
REQUEUE_SETTLED = 1800  # a relaunched unit that ran this long starts its backoff over
# a unit preempted for a waiting higher-priority job (not stopped for its own memory) backs off at most this long: on
# 2026-11-24 a 4 GB low fill preempted three times by medium jobs reached a 32-minute backoff and held the low queue
# head while 25-43 GB stood free (only 'spare' backfills ran behind it)
REQUEUE_PREEMPT_DELAY_MAX = 600
STALE_WAITING_SECONDS = 3600  # a non-requeued queue entry no `run` refreshed for this long is dropped from the file
# Measuring the claims (systemctl and docker per unit, smaps_rollup per process) took 6-10 s on 2026-11-25 and ran inside
# the allocator lock in every `run` poll and guard cycle: with ~20 waiting builder checks a poll waited ~60 s for the
# lock, admissions went one per ~8 s machine-wide, and 2 GB checks waited minutes with 20+ GB free. Measurement now runs
# outside the lock into a shared cache (shared_usage) that `run`, `status` and the guard reuse for USAGE_TTL seconds;
# only claims admitted after the cached measurement are measured under the lock. NATLANG_LEDGER_SHARED_USAGE=0 restores
# measuring under the lock.
USAGE_TTL = 15
USAGE_LOCK_WAIT = 15  # longest wait for another process's measurement before measuring alone
RUN_POLL_SECONDS = 5  # a waiting `run` retries this often (was 30 while each try held the lock for seconds)
FAMILY_PEAKS_MAX = 4000  # learned peaks kept, most recently updated first (36k one-off families made the file 1.9 MB)
# A unit backfilled behind a waiting head is not preempted for that same head for this long (see backfill_hold).
BACKFILL_HOLD = RAMP_SECONDS
# Conservative backfill (may_backfill): a job the queue head cannot preempt may borrow at most this share of the
# head's remaining shortfall.
BACKFILL_SHARE = 0.25
UNREACHABLE_WARN_SECONDS = 600  # the guard repeats a high head's 'cannot fit' event at most this often
# A guard stop gives the victim its declared grace (``run --stop-seconds``) to write its full checkpoint (latents and
# optimizer: ~4 min for Mellum's 47 GB state), and kills at once only below this emergency level (under the floor).
EMERGENCY_GB = 3
# Stop grace scales with the job (owner 2026-10-10: "the guard should be different for smaller models"): the bytes
# its family last checkpointed (the shared writer logs every write, train/trajectory_state.py) over the measured write
# throughput, times a margin, plus a few seconds to reach a step boundary. A family that never checkpointed (tests,
# probes, no state) gets the minimum. An explicit ``run --stop-seconds`` overrides.
CHECKPOINT_WRITES = os.path.expanduser(os.environ.get('NATLANG_CHECKPOINT_WRITES',
                                                      '~/.local/state/natlang/checkpoint-writes.jsonl'))
GRACE_MIN, GRACE_MARGIN, GRACE_SLACK = 5.0, 2.0, 15.0
STOP_MIN_RELIEF = GIB // 2   # bytes a floor stop must free at least
# A training container may set HOME=/tmp and write its checkpoint timing log
# there, outside the host guard's namespace.  Until a shared timing sample is
# available, still give high-priority experiments time to finish an atomic
# optimizer checkpoint.  The separate emergency-memory threshold can end this
# grace early when the host is genuinely at risk.
UNMEASURED_HIGH_EXPERIMENT_GRACE = 90.0
DEFAULT_THROUGHPUT = 150e6  # bytes/s when nothing was measured yet (v3: 46.8 GB in ~250 s, ~190 MB/s)



def _systemd_run_expands_environment():
    """systemd-run 254+ expands $VAR in the command unless told not to; older managers (for example 249) have neither the
    expansion nor the option, so the argv already reaches the unit verbatim."""
    try:
        out = (subprocess.run(['systemd-run', '--version'], capture_output=True, text=True).stdout or "")
        out = out.split()
        return int(out[1]) >= 254
    except (OSError, ValueError, IndexError):
        return True


NO_EXPAND = ['--expand-environment=no'] if _systemd_run_expands_environment() else []

def mem_available():
    with open('/proc/meminfo') as stream:
        for line in stream:
            if line.startswith('MemAvailable:'):
                return int(line.split()[1]) * 1024
    raise RuntimeError('MemAvailable missing from /proc/meminfo')


def mem_total():
    with open('/proc/meminfo') as stream:
        for line in stream:
            if line.startswith('MemTotal:'):
                return int(line.split()[1]) * 1024
    raise RuntimeError('MemTotal missing from /proc/meminfo')


def mem_free():
    with open('/proc/meminfo') as stream:
        for line in stream:
            if line.startswith('MemFree:'):
                return int(line.split()[1]) * 1024
    raise RuntimeError('MemFree missing from /proc/meminfo')


# Bulk archive volumes are left out (2026-10-12: a full-volume walk sat in uncommitted D state for 80 min and held the lock);
# balloon_reclaim evicts what the walk cannot reach. Add roots with NATLANG_CACHE_ROOTS.
CACHE_ROOTS = ['~/natlang', '~/data', '~/natlang-data-nvme', '~/.cache']
RELEASE_SECONDS = 240  # a walk stops itself after this long; a lock older than twice this is taken over


def reclaimable():
    """Memory the kernel counts as available but not free: roughly the clean page cache a release can drop."""
    return mem_available() - mem_free()


def has_gb10():
    if os.uname().machine != 'aarch64':
        return False
    try:
        names = subprocess.run(['nvidia-smi', '--query-gpu=name', '--format=csv,noheader'],
                               capture_output=True, text=True, timeout=5, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        return False
    return any(name.strip() == 'NVIDIA GB10' for name in names.splitlines())


def cuda_cache_reclaim_enabled(args, *, auto=True):
    override = getattr(args, 'cuda_cache_reclaim', None)
    return override if override is not None else auto and has_gb10()


def start_release():
    """Give reclamation its own memory limit, outside the waiter or guard's cgroup."""
    idle = ['ionice', '-c3'] if shutil.which('ionice') else []
    own_unit = ['systemd-run', '--user', '--quiet', '--pipe', '--wait', '--collect', '--unit', 'natlang-cache-reclaim',
                '-p', 'MemoryMax=26G', '-p', 'MemorySwapMax=0', '-p', f'RuntimeMaxSec={2 * RELEASE_SECONDS}']
    own_unit += [f'--setenv={name}={os.environ[name]}'
                 for name in ('NATLANG_MEMORY_LEDGER', 'NATLANG_CACHE_ROOTS') if name in os.environ]
    with contextlib.suppress(OSError):
        return subprocess.Popen(own_unit + idle + [sys.executable, os.path.abspath(__file__), 'release-cache'],
                                stdout=subprocess.PIPE, text=True, start_new_session=True)


def take_release_lock():
    """Claim the single-walk slot: a pid file instead of a flock, so a walk stuck in D state (unkillable, lock held)
    cannot block later releases beyond RELEASE_SECONDS x 2. None when a live walk is within its time."""
    path = STATE + '.release.pid'
    try:
        info = json.load(open(path))
        if time.time() - info['started'] < 2 * RELEASE_SECONDS and os.path.exists(f'/proc/{info["pid"]}'):
            return None
    except (OSError, ValueError, KeyError):
        pass
    json.dump({'pid': os.getpid(), 'started': time.time()}, open(path, 'w'))
    return path


def release_cache(roots=None, min_bytes=16 << 20, seconds=None):
    """posix_fadvise(DONTNEED) on every file of at least ``min_bytes`` under the roots: drops only clean cached
    pages (dirty pages and mapped pages in use stay), so running jobs at worst re-read from disk. One walk at a
    time: the roots include a slow disk with millions of small files, and concurrent walks only thrash it."""
    roots = roots or [r for r in os.environ.get('NATLANG_CACHE_ROOTS', '').split(':') if r] or CACHE_ROOTS
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    lock = take_release_lock()
    if not lock:
        return {'skipped': 'another cache release is running'}
    deadline = time.time() + (seconds or RELEASE_SECONDS)
    before, files = mem_free(), 0
    for root in roots:
        for directory, subdirs, names in os.walk(os.path.expanduser(root)):
            if time.time() > deadline:
                break
            # Hidden directories (.git, sync histories) and package trees hold many small files and no data a job reads.
            subdirs[:] = [d for d in subdirs if not d.startswith('.') and d not in ('node_modules', 'proc')]
            for name in names:
                if time.time() > deadline:
                    break
                path = os.path.join(directory, name)
                try:
                    if os.path.islink(path) or os.path.getsize(path) < min_bytes:
                        continue
                    fd = os.open(path, os.O_RDONLY)
                    try:
                        os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
                        files += 1
                    finally:
                        os.close(fd)
                except OSError:
                    pass
    walked = mem_free()
    ballooned = balloon_reclaim()
    with contextlib.suppress(OSError):
        os.remove(lock)
    return {'files': files, 'free_before_gb': round(before / GIB, 1), 'free_after_walk_gb': round(walked / GIB, 1),
            'ballooned_gb': ballooned, 'free_after_gb': round(mem_free() / GIB, 1)}


def inactive_file():
    with open('/proc/meminfo') as stream:
        for line in stream:
            if line.startswith('Inactive(file):'):
                return int(line.split()[1]) * 1024
    return 0


def cgroup_balloon_headroom(root='/sys/fs/cgroup', membership='/proc/self/cgroup', reserve=256 << 20):
    """Hard allocation room in this cgroup AND its ancestors; unknown means no balloon."""
    try:
        with open(membership) as stream:
            relative = next(line.strip().split(':', 2)[2] for line in stream if line.startswith('0::'))
        root = os.path.abspath(root)
        current = os.path.abspath(os.path.join(root, relative.lstrip('/')))
        if os.path.commonpath((root, current)) != root:
            return 0
        available = float('inf')
        while True:
            try:
                with open(os.path.join(current, 'memory.max')) as stream:
                    maximum = stream.read().strip()
            except FileNotFoundError:
                # The host's v2 root has controllers but no memory.max. A
                # namespaced root with a real limit still takes the normal path.
                if current == root and os.path.isfile(os.path.join(root, 'cgroup.controllers')):
                    return available
                raise
            if maximum != 'max':
                with open(os.path.join(current, 'memory.current')) as stream:
                    used = int(stream.read())
                available = min(available, max(0, int(maximum) - used - reserve))
            if current == root:
                return available
            current = os.path.dirname(current)
    except (OSError, ValueError, StopIteration):
        return 0


def balloon_reclaim(keep_available=16 * GIB, limit=24 * GIB):
    """Evict page cache the walk cannot reach (files outside the roots, container layers): touch anonymous memory
    one GiB at a time, which makes the kernel reclaim inactive file pages, then free it. CUDA on the GB10 never
    triggers that reclaim itself. Bounded by the inactive file cache, and stops while MemAvailable stays above
    ``keep_available`` (twice the guard's default floor). Returns the GiB touched."""
    size = min(limit, inactive_file() - 2 * GIB, mem_available() - keep_available,
               cgroup_balloon_headroom())
    chunks = []
    try:
        while ((len(chunks) + 1) * GIB <= size and mem_available() > keep_available
               and cgroup_balloon_headroom() >= GIB):
            chunk = mmap.mmap(-1, GIB)
            for offset in range(0, GIB, mmap.PAGESIZE):
                chunk[offset] = 1
            chunks.append(chunk)
    finally:
        for chunk in chunks:
            chunk.close()
    return len(chunks)


def gpu_usage():
    """CUDA memory per pid from nvidia-smi; empty when nvidia-smi is unavailable."""
    try:
        out = subprocess.run(['nvidia-smi', '--query-compute-apps=pid,used_memory', '--format=csv,noheader,nounits'],
                             capture_output=True, text=True, timeout=20).stdout
    except (OSError, subprocess.TimeoutExpired):
        return {}
    usage = {}
    for line in out.splitlines():
        parts = [p.strip() for p in line.split(',')]
        if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
            usage[int(parts[0])] = int(parts[1]) * 2**20
    return usage


def cuda_free_bytes():
    """Free discrete GPU memory reported by the driver, including non-ledger users."""
    try:
        result = subprocess.run(['nvidia-smi', '--query-gpu=memory.free', '--format=csv,noheader,nounits'],
                                capture_output=True, text=True, timeout=20, check=True)
        values = [int(line.strip()) for line in result.stdout.splitlines() if line.strip().isdigit()]
    except (OSError, subprocess.TimeoutExpired, subprocess.CalledProcessError):
        return None
    return sum(values) * 2**20 if values else None


def cuda_headroom(live, gpu):
    """VRAM left after reserving each running discrete-GPU claim's unspent budget."""
    free = cuda_free_bytes()
    if free is None:
        return None
    for unit, claim in live.items():
        if claim.get('cuda_budget'):
            used = unit_cuda(unit, gpu, claim.get('command'), claim.get('spec', {}).get('containers') or ())
            free -= max(0, claim['cuda_budget'] - used)
    return free


def cuda_fits_entry(entry, free):
    budget = entry.get('cuda_budget') or entry.get('spec', {}).get('cuda_budget')
    return not budget or (free is not None and free >= budget)


def unit_state(unit):
    out = subprocess.run(['systemctl', '--user', 'show', unit, '-p', 'ActiveState', '-p', 'ControlGroup'],
                         capture_output=True, text=True).stdout
    fields = dict(line.split('=', 1) for line in out.splitlines() if '=' in line)
    return fields.get('ActiveState', 'inactive'), fields.get('ControlGroup', '')


def cgroup_usage(root, gpu):
    """Host memory charged to a cgroup plus CUDA memory of its processes; None when it is gone."""
    try:
        host = int(open(os.path.join(root, 'memory.current')).read())
        pids = [int(p) for p in open(os.path.join(root, 'cgroup.procs')).read().split()]
    except OSError:
        return None
    # Page cache charged to the cgroup is reclaimable, not the job's working set: a job writing a 47 GB checkpoint
    # otherwise reads 10+ GB over its real use. Shared memory (also counted as file) stays.
    try:
        stat = dict(line.split() for line in open(os.path.join(root, 'memory.stat')))
        host -= max(0, int(stat.get('file', 0)) - int(stat.get('shmem', 0)))
    except (OSError, ValueError):
        pass
    # Anonymous memory a process freed with MADV_FREE (torch's mimalloc CPU allocator on the GB10 build) stays charged
    # as anon until the kernel reclaims it, but it is reclaimable like page cache: a 12B model's freed host staging
    # read ~22 GB over the job's working set (plans/mellum-port.md "Warm-up step profile").
    host -= sum(lazyfree_bytes(pid) for pid in pids)
    return max(0, host) + sum(gpu.get(pid, 0) for pid in pids)


PROC = '/proc'


def lazyfree_bytes(pid):
    """``LazyFree`` of a process (``smaps_rollup``): freed anonymous pages the kernel may drop without writeback; 0
    when unreadable."""
    try:
        with open(os.path.join(PROC, str(pid), 'smaps_rollup')) as f:
            for line in f:
                if line.startswith('LazyFree:'):
                    return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    return 0


def container_cgroups(names):
    """The cgroups of the running containers among ``names``: a container's processes are Docker's, not the unit's, so
    the unit's own cgroup shows only the docker client. One ``docker inspect`` for all names (missing ones are skipped;
    two names of one container count once)."""
    if not names:
        return []
    try:
        out = subprocess.run(['docker', 'inspect', '-f', '{{.Id}} {{.State.Running}}', *names],
                             capture_output=True, text=True).stdout.split('\n')
    except FileNotFoundError:
        return []
    ids = [line.split()[0] for line in out if line.strip().endswith(' true')]
    return [f'/sys/fs/cgroup/system.slice/docker-{i}.scope' for i in dict.fromkeys(ids)]


def resource_bearing_state(active):
    """Stopping services retain their claim until systemd finishes their resource lifetime.

    NATLANG_LEDGER_COUNT_DEACTIVATING=0 restores legacy accounting for diagnosis.
    It does not change cancellation, restart eligibility or unit completion.
    """
    return active in ('active', 'activating', 'reloading') or (
        active == 'deactivating' and os.environ.get('NATLANG_LEDGER_COUNT_DEACTIVATING', '1') != '0')


def unit_usage(unit, gpu, command=None, containers=(), cuda_separate=False):
    """Host memory charged to the unit's cgroup plus CUDA memory of its processes, and the same for every container it
    runs (unit_containers: named by its command, declared with ``run --container``, named by a docker client in its
    cgroup, or named like the unit). 2026-10-12: a wrapper's view-ask container used 12.9 GiB while its claim read 0, so
    preemption underestimated what stopping it frees and a high head was starved by backfill."""
    active, cgroup = unit_state(unit)
    if not resource_bearing_state(active) or not cgroup:
        return None
    # A discrete GPU's VRAM is outside MemAvailable. Counting it as host use
    # starves unrelated CPU collectors; unified-memory machines keep the
    # original combined accounting.
    charged_gpu = {} if cuda_separate else gpu
    used = cgroup_usage('/sys/fs/cgroup' + cgroup, charged_gpu)
    if used is None:
        return None
    roots = container_cgroups(unit_containers(unit, command, containers, cgroup=cgroup))
    return used + sum(cgroup_usage(root, charged_gpu) or 0 for root in roots)


@contextlib.contextmanager
def ledger():
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with open(STATE + '.lock', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.load(open(STATE)) if os.path.exists(STATE) else {'schema': 'natlang.memory-ledger/1', 'claims': {}, 'events': []}
        yield state
        state['events'] = state['events'][-500:]
        tmp = STATE + '.tmp'
        json.dump(state, open(tmp, 'w'), indent=2)
        os.replace(tmp, STATE)


def prune_stale_waiting(state, now=None):
    """Drop queue entries of ``run`` calls that stopped refreshing them long ago (2026-11-24: 238 such entries from
    2026-10-12 on, ignored by ``waiting_order`` after WAITER_TTL but never removed). Requeued units stay: the guard
    relaunches them."""
    now = now or time.time()
    waiting = state.get('waiting') or {}
    for unit in [u for u, w in waiting.items()
                 if not w.get('requeued') and 'seen' in w and now - w['seen'] > STALE_WAITING_SECONDS]:
        waiting.pop(unit)


def read_snapshot(state_path=None):
    """One committed observational snapshot, without allocator locking or writes.

    Writers publish via os.replace under ledger(); an open descriptor sees one
    complete version even if a later admission replaces the pathname. Missing is
    empty, but malformed/unreadable existing state must remain an error.
    """
    try:
        with open(state_path or STATE) as stream:
            return json.load(stream)
    except FileNotFoundError:
        return {'schema': 'natlang.memory-ledger/1', 'claims': {}, 'events': []}


def claimed_budget(unit, state_path=None):
    """The current budget (bytes) of ``unit``'s claim, read without modifying the ledger (the guard may have raised it
    since admission); None when the ledger or the claim is absent. Jobs read their own claim with this
    (``NATLANG_LEDGER_UNIT``) to size their memory plans to it."""
    path = state_path or STATE
    unit = unit if unit.endswith('.service') else unit + '.service'
    try:  # no lock: writers replace the file atomically, and the guard may hold the lock for seconds
        state = read_snapshot(path)
    except (OSError, ValueError):
        return None
    claim = state.get('claims', {}).get(unit)
    if not claim:
        return None
    return int(claim.get('cuda_budget') or claim['budget'])


def owned_units(state_path=None, now=None):
    """Read admitted/queued ownership without GPU probes or changing scheduler state.

    Claims also cover the guard's stop-to-requeue transition. A missing ledger is
    empty; an unreadable/corrupt existing ledger is unknown and must not invite a
    duplicate launch. Existing waiting-order policy decides transient expiration.
    """
    path = state_path or STATE
    state = read_snapshot(path)
    if state.get('schema') != 'natlang.memory-ledger/1':
        raise ValueError('unsupported ledger ownership snapshot')
    return set(state.get('claims', {})) | {unit for unit, _ in waiting_order(state, now=now)}


def unit_owned(unit, state_path=None, now=None):
    name = unit if unit.endswith('.service') else unit + '.service'
    return name in owned_units(state_path, now=now)


def own_host_usage(pid='self'):
    """Host memory the guard counts for the cgroup of ``pid`` (cgroup_usage without CUDA); None outside cgroup v2."""
    try:
        line = next(l for l in open(f'/proc/{pid}/cgroup') if l.startswith('0::'))
    except (OSError, StopIteration):
        return None
    return cgroup_usage('/sys/fs/cgroup' + line.split('::', 1)[1].strip(), {})


def container_name(command):
    """The container a unit's command attaches to or runs (``docker start -a NAME`` or ``docker run --name NAME``):
    stopping the unit only ends the docker client, so the container must be stopped by name."""
    text = ' '.join(command) if isinstance(command, list) else str(command or '')
    found = re.search(r'docker start (?:-a|--attach) (\S+)', text) or \
        re.search(r'docker run\b.*?--name[ =](\S+)', text)
    return found.group(1).strip("'\"") if found else None


def family(unit):
    """A unit's job family: its name without trailing time/hash suffixes (natlang-foo-test-210556 → natlang-foo-test)."""
    return re.sub(r'(-[0-9a-f]{4,})+$', '', unit.removesuffix('.service'))


def learned_budget(state, unit, budget):
    """The admission budget: at least the family's measured peak plus 10% (guessed budgets were the main cause of
    over-budget stops and of refused admissions)."""
    peak = state.get('family_peaks', {}).get(family(unit), 0)
    return max(budget, min(int(peak * 1.1), mem_total() - 2 * 8 * GIB))


def unit_cuda(unit, gpu, command=None, containers=()):
    """CUDA memory held by the unit's processes and its containers (from nvidia-smi's per-pid list)."""
    active, cgroup = unit_state(unit)
    if not resource_bearing_state(active) or not cgroup:
        return 0
    roots = ['/sys/fs/cgroup' + cgroup, *container_cgroups(unit_containers(unit, command, containers, cgroup=cgroup))]
    total = 0
    for root in roots:
        with contextlib.suppress(OSError, ValueError):
            total += sum(gpu.get(int(p), 0) for p in open(os.path.join(root, 'cgroup.procs')).read().split())
    return total


def record_family_peak(state, unit, peak):
    """Remember the family's measured peak (it sizes the family's next admission); the most recently updated
    FAMILY_PEAKS_MAX families are kept."""
    peaks = state.setdefault('family_peaks', {})
    name = family(unit)
    peaks[name] = max(peaks.pop(name, 0), peak)
    for stale in list(peaks)[:max(0, len(peaks) - FAMILY_PEAKS_MAX)]:
        del peaks[stale]


def measure_claims(claims, gpu):
    """Each claim's measured use (None when its unit is not running) and whether its processes hold CUDA memory
    (checked only for claims not yet marked as GPU units)."""
    measured = {}
    for unit, claim in claims.items():
        declared = claim.get('spec', {}).get('containers') or ()
        used = unit_usage(unit, gpu, claim.get('command'), declared, cuda_separate=bool(claim.get('cuda_budget')))
        cuda = bool(gpu and used is not None and not claim.get('gpu')
                    and unit_cuda(unit, gpu, claim.get('command'), declared))
        measured[unit] = {'used': used, 'cuda': cuda}
    return measured


def usage_cache_path():
    return STATE + '.usage.json'


def read_usage_cache(max_age=USAGE_TTL):
    """The shared measurement when it is younger than ``max_age`` seconds, else None."""
    try:
        with open(usage_cache_path()) as stream:
            usage = json.load(stream)
        if time.time() - usage['time'] < max_age:
            usage['gpu'] = {int(pid): size for pid, size in usage.get('gpu', {}).items()}
            return usage
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass
    return None


def shared_usage(force=False, observer=False):
    """(gpu, usage): the claims' measured use, taken outside the allocator lock and shared between processes for
    USAGE_TTL seconds (one measurement at a time; others wait for it, at most USAGE_LOCK_WAIT seconds, and reuse it).
    ``usage`` is None when sharing is off (NATLANG_LEDGER_SHARED_USAGE=0) or the ledger is unreadable: live_claims
    then measures under the lock. ``force`` (the guard) always measures afresh; an ``observer`` (status) never waits
    for another measurement, so a stuck probe of its own cannot hold admissions either."""
    if os.environ.get('NATLANG_LEDGER_SHARED_USAGE', '1') == '0':
        return gpu_usage(), None
    if not force and (usage := read_usage_cache()):
        return usage['gpu'], usage
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with contextlib.ExitStack() as held:
        if not observer:
            lock = held.enter_context(open(STATE + '.usage.lock', 'w'))
            deadline = time.time() + USAGE_LOCK_WAIT
            while True:  # bounded: a measurement stuck in a probe must not hold every waiter
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    if time.time() >= deadline:
                        break
                    time.sleep(0.2)
            if not force and (usage := read_usage_cache()):
                return usage['gpu'], usage
        at = time.time()
        try:
            claims = read_snapshot().get('claims') or {}
        except (OSError, ValueError):
            return gpu_usage(), None
        gpu = gpu_usage()
        usage = {'time': at, 'gpu': gpu, 'units': measure_claims(claims, gpu)}
        tmp = usage_cache_path() + f'.{os.getpid()}.{id(usage)}.tmp'
        with contextlib.suppress(OSError):
            with open(tmp, 'w') as stream:
                json.dump(dict(usage, gpu={str(pid): size for pid, size in gpu.items()}), stream)
            os.replace(tmp, usage_cache_path())
    return gpu, usage


def live_claims(state, gpu, usage=None):
    """Claims whose unit still runs, with measured use and the highest use measured so far; claims of finished
    units are released. ``usage`` (shared_usage) supplies measurements taken after a claim's admission; other claims
    are measured now."""
    live = {}
    measured_units = (usage or {}).get('units') or {}
    for unit, claim in list(state['claims'].items()):
        declared = claim.get('spec', {}).get('containers') or ()
        if unit in measured_units and usage['time'] >= claim['admitted']:
            used, at, cuda = measured_units[unit]['used'], usage['time'], measured_units[unit].get('cuda')
        else:
            used, at, cuda = unit_usage(unit, gpu, claim.get('command'), declared,
                                        cuda_separate=bool(claim.get('cuda_budget'))), time.time(), None
        if used is None and at - claim['admitted'] > 30:  # give systemd a moment to start the unit
            if claim.get('peak'):  # the family's measured peak sizes its next admission
                record_family_peak(state, unit, claim['peak'])
            del state['claims'][unit]
            state['events'].append({'time': time.time(), 'event': 'released', 'unit': unit})
            continue
        if not claim.get('gpu') and (cuda if cuda is not None else
                                     gpu and unit_cuda(unit, gpu, claim.get('command'), declared)):
            claim['gpu'] = True
        claim['peak'] = max(claim.get('peak', 0), used or 0)
        claim.setdefault('peak_since', time.time())
        live[unit] = dict(claim, used=used or 0)
    return live


def fixed_claim(claim):
    """A claim that always reserves its whole unspent budget (``--fixed-claim``, older name ``--hold-budget``)."""
    return bool(claim.get('hold_budget') or claim.get('fixed_claim'))


def priority_of(claim):
    """Numeric priority (1 low, 2 medium, 3 high) from ``run --priority``, else the class default."""
    return PRIORITIES[claim.get('priority') or DEFAULT_PRIORITY.get(claim.get('class'), 'medium')]


def resumable(claim):
    """Whether the guard may stop the unit for a higher priority and relaunch it later: declared at ``run``, default
    true for experiments and collections (their commands resume from checkpoints), false for services."""
    declared = claim.get('resumable')
    if declared is None:  # undeclared: tests, checks and jobs the ledger launched are rerunnable; services and adopted units are not
        return claim.get('class') != 'service' and not claim.get('adopted')
    return bool(declared)  # without a launch spec it is stopped and logged, and its owner restarts it


def outstanding(claim, now=None):
    """What a running claim still reserves beyond its use: the unspent budget times its reserve fraction (whole while
    ramping up or fixed)."""
    now = now or time.time()
    unspent = max(0, claim['budget'] - claim['used'])
    if fixed_claim(claim) or now - claim['admitted'] < RAMP_SECONDS:
        return unspent
    return int(unspent * RESERVE_FRACTION['gpu' if claim.get('gpu') and not claim.get('cuda_budget') else 'cpu'])


def headroom(state, gpu, usage=None):
    live = live_claims(state, gpu, usage) if usage else live_claims(state, gpu)
    return mem_available() - sum(outstanding(c) for c in live.values()), live


def blocked_by(live, wanted=None, count=3):
    """Names of what keeps a waiting job out, for a refusal message: with ``wanted`` the units it cannot preempt, else
    the claims reserving the most memory."""
    if wanted:
        rows = non_preemptible(live, wanted, count)
        return ' (not preemptible: ' + ', '.join(f'{r["unit"]} {r["held_gb"]} GiB, {r["reason"]}' for r in rows) + ')' \
            if rows else ''
    top = [(u, c) for u, c in sorted(live.items(), key=lambda item: -outstanding(item[1]))[:count]
           if outstanding(c) >= GIB]
    return ' (blocked by ' + ', '.join(f'{u} {outstanding(c) / GIB:.0f} GiB reserved of {c["budget"] / GIB:.0f} '
                                        f'claimed' for u, c in top) + ')' if top else ''


def waiting_order(state, now=None):
    """The queue of jobs waiting for room, head first: higher priority first, then eligible before a requeued unit in its
    backoff, then the earlier request. Entries of
    waiting ``run`` calls expire when not refreshed; requeued units (preempted or stopped under pressure) stay."""
    now = now or time.time()
    entries = [(u, w) for u, w in state.get('waiting', {}).items()
               if w.get('requeued') or now - w.get('seen', 0) < WAITER_TTL]
    for _, entry in entries:
        if entry.get('spec'):
            entry['reserve'] = spec_reserve(entry['spec'], entry['budget'])
        elif 'reserve_explicit' in entry and not entry['reserve_explicit']:
            entry['reserve'] = default_reserve(entry['budget'])
    # within one priority, a requeued unit still in its backoff (not_before ahead) queues behind the eligible ones: as
    # the head it held its whole need (budget + reserve) against every same-priority job for its backoff (2026-11-24:
    # a 4 GB low fill in a 32-min backoff kept a 4 GB preflight out while 28-31 GB stood free; spare backfill needed
    # both needs, ~38 GB). A higher-priority unit in backoff still precedes every lower one.
    return sorted(entries, key=lambda item: (-PRIORITIES[item[1]['priority']],
                                             bool(item[1].get('requeued') and now < item[1].get('not_before', 0)),
                                             item[1]['since'], item[0]))


def conservative_backfill():
    """Backfill mode: conservative (default) or the pre-2026-11-23 rule with NATLANG_LEDGER_BACKFILL=legacy."""
    return os.environ.get('NATLANG_LEDGER_BACKFILL', 'conservative') != 'legacy'


def reclaimable_by(claim, wanted):
    """Whether the head ``wanted`` can take this claim's room back by preemption: resumable, strictly lower priority."""
    return resumable(claim) and priority_of(claim) < PRIORITIES[wanted['priority']]


def lent_to_backfill(live, head, wanted):
    """Running units backfilled behind ``head`` that it cannot preempt: memory lent out of the head's future room."""
    return {u: c for u, c in live.items() if c.get('backfilled_behind') == head and not reclaimable_by(c, wanted)}


def backfill_allowance(live, free, head, wanted):
    """Bytes that may still be lent to non-reclaimable backfills behind a blocked head: BACKFILL_SHARE of the head's
    own shortfall (its need minus what it could get by preempting everything below it, as if nothing had been lent),
    minus the budgets already lent. The shortfall shrinks as the units the head waits on end, so lending stops as the
    head nears its start and ends altogether when the lent units alone keep it out; finished backfills raise free
    memory but never the allowance. A stream of small jobs therefore cannot starve the head (2026-11-23: a 32 GB
    medium held measurement waited 4 h at the head while same-priority 2-17 GB jobs took each freed GB)."""
    need = wanted['budget'] + wanted['reserve']
    lent = lent_to_backfill(live, head, wanted)
    obtainable = free + sum(c['used'] + outstanding(c) for c in live.values() if reclaimable_by(c, wanted))
    shortfall = need - obtainable - sum(c['used'] + outstanding(c) for c in lent.values())
    return int(BACKFILL_SHARE * max(0, shortfall)) - sum(c['budget'] for c in lent.values())


def may_backfill(live, free, head, wanted, entry, cuda_free=None):
    """How a waiting job behind the queue head ``head`` (``wanted``) may start now, or None. ``entry`` has its budget,
    reserve, priority, resumable and optional cuda_budget. Conservative backfill (standard batch-scheduler practice,
    without runtime estimates, which the ledger does not have): a backfill must fit by real headroom and must not
    delay the head, which holds when
      spare        its start leaves the head's whole need (budget + reserve) free on top of its own; or, while the head
                   is blocked (head_blocked: it cannot fit even with preemption),
      reclaimable  the head can preempt it (resumable and strictly lower priority) when room returns; or
      lent         its budget fits within backfill_allowance, a quarter of the head's remaining shortfall.
    Same-priority, service and --no-resumable jobs backfill only as spare or lent. NATLANG_LEDGER_BACKFILL=legacy
    restores the earlier rule (any resumable job behind a blocked head, which starved same-priority heads)."""
    if not (fits(free, entry['budget'], entry['reserve']) and cuda_fits_entry(entry, cuda_free)):
        return None
    if not conservative_backfill():
        return 'legacy' if entry.get('resumable') and head_blocked(live, free, wanted, head, cuda_free) else None
    head_cuda = wanted.get('cuda_budget') or wanted.get('spec', {}).get('cuda_budget') or 0
    if fits(free - wanted['budget'] - wanted['reserve'], entry['budget'], entry['reserve']) and \
            cuda_fits_entry(entry, None if cuda_free is None else cuda_free - head_cuda):
        return 'spare'
    if not head_blocked(live, free, wanted, head, cuda_free):
        return None
    if entry.get('resumable') and PRIORITIES[entry['priority']] < PRIORITIES[wanted['priority']]:
        return 'reclaimable'
    if entry['budget'] <= backfill_allowance(live, free, head, wanted):
        return 'lent'
    return None


def may_start(order, unit, can_backfill, fit):
    """Whether a waiting job may start now. The head starts when it fits. Others backfill when ``can_backfill``
    (may_backfill): a big waiting head must not starve the queue behind it (2026-10-12: a 1 GB watcher waited behind
    a 75 GB high job while 17 GB was free), and a backfill must never take room the head is about to get."""
    return fit and (order[0][0] == unit or can_backfill)


def head_blocked(live, free, wanted, head=None, cuda_free=None):
    """Whether a waiting head can neither start nor be helped by preemption now: it does not fit, and stopping every
    unit it may preempt would not make it fit. Only then may a unit backfill behind it. Otherwise the room is the head's
    (it fits, or the guard is about to make it fit), and a backfill would only take that room until the guard preempts
    it again (2026-10-12: renders admitted by `run` between two polls of the head were preempted a second later)."""
    return (not cuda_fits_entry(wanted, cuda_free) or
            (not fits(free, wanted['budget'], wanted['reserve']) and
             not preemption_plan(live, free, wanted, head=head)))


def backfill_held(claim, head, now=None):
    """Hysteresis against a backfill/preemption livelock (2026-10-12: renders backfilled behind a non-fitting bench were
    preempted for it, relaunched, preempted again, for 15 minutes, as Mellum v4's use swung by 30 GB around the head's
    threshold; neither made progress). A unit backfills only while its head is blocked (head_blocked); a later swing
    that would let the head fit if the backfilled unit stopped does not preempt it for that same head until it has run
    BACKFILL_HOLD seconds. Each launch then does real work, and the head waits at most that long longer. A different
    head (a new, higher job) and a high head (training outranks a backfill's minutes; 2026-10-12 a Mellum relaunch
    waited behind backfill) are not held off, and the floor-pressure stops (victim) ignore the hold. Simpler than
    tracking each head's shortfall: the fluctuation is in other units' use, which no recorded shortfall predicts."""
    return bool(head and claim.get('backfilled_behind') == head
                and (now or time.time()) - claim['admitted'] < BACKFILL_HOLD)


def unreachable(live, free, wanted, available=None):
    """Why a waiting job could not start even if every unit it may preempt stopped, or None when it could: its need
    (budget plus reserve) against the most it could get, the non-preemptible claims in the way, and the memory used
    outside the ledger. The guard logs this loudly for a high head (2026-10-12: Mellum v4's relaunch needed 107.5 GB
    with ~104 GB obtainable, ~18 GB held by non-ledger processes, and waited silently while backfill ran). Shrinking
    the reserve would not help: it is already below the guard's floor, which would then stop the job itself."""
    need = wanted['budget'] + wanted['reserve']
    obtainable = free + sum(c['used'] + outstanding(c) for c in live.values()
                            if resumable(c) and priority_of(c) < PRIORITIES[wanted['priority']])
    if obtainable >= need:
        return None
    available = mem_available() if available is None else available
    return {'need_gb': round(need / GIB, 1), 'obtainable_gb': round(obtainable / GIB, 1),
            'short_gb': round((need - obtainable) / GIB, 1), 'blocked_by': non_preemptible(live, wanted),
            'outside_ledger_gb': round(max(0, mem_total() - available - sum(c['used'] for c in live.values())) / GIB, 1),
            'remedy': 'lower its budget (reset-peak --to-gb for a learned peak) or free the memory outside the ledger'}


def plan_launch(state, head, wanted, backfill, free, cuda_free=None):
    """Whether the guard relaunches a requeued unit now: the backfill candidate when the head waits for room, else the
    head itself when it fits. Never while it is still active or one of its containers still runs."""
    name, entry = backfill if backfill else (head, wanted)
    return bool(entry.get('requeued') and time.time() >= entry['not_before'] and name not in state['claims']
                and unit_state(name)[0] not in ('active', 'activating', 'deactivating')
                and (backfill or fits(free, entry['budget'], entry['reserve']))
                and cuda_fits_entry(entry, cuda_free)
                and not any(container_running(n) for n in entry.get('containers', ())))


def configured_unified_memory():
    """An explicit local hardware policy keeps the reserve intact when GPU discovery is unavailable."""
    memory = machine_profile(strict=True).get('memory', {})
    if not isinstance(memory, dict):
        raise ValueError('machine configuration [memory] must be a table')
    unified = memory.get('unified_memory', False)
    if not isinstance(unified, bool):
        raise ValueError('machine configuration memory.unified_memory must be true or false')
    return unified


@functools.lru_cache(maxsize=1)
def dgx_reserve_required():
    """Identify local unified-memory policy once per ledger process, without a hostname assumption.

    The local machine profile or an actual NVIDIA GB10 keeps the 15 GiB reserve.
    Remote execution-profile labels and CPU architecture alone are not hardware evidence.
    """
    return configured_unified_memory() or has_gb10()


def default_reserve(budget):
    """Leave 15 GiB on the DGX for diagnostics; other machines leave a quarter of the budget (1–8 GiB).

    An explicit run --reserve-gb overrides either policy. Cache only machine identity, never the job budget.
    """
    if dgx_reserve_required():
        return 15 * GIB
    return int(min(8 * GIB, max(GIB, 0.25 * budget)))


def spec_reserve(spec, budget):
    """The reserve of a launch spec: the explicit ``--reserve-gb``, else the default for ``budget``. Specs written
    before the reserve was proportional carry no ``reserve_explicit`` and take the default."""
    return spec['reserve'] if spec.get('reserve_explicit') and spec.get('reserve') is not None else default_reserve(budget)


def fits(free, budget, reserve):
    """Real-headroom admission: free is MemAvailable minus what running claims still reserve."""
    return free - budget >= reserve


def preemption_plan(live, free, wanted, graces=None, head=None, now=None):
    """The running units to stop (in order) so a waiting job of ``wanted`` = {priority, budget, reserve} fits: only
    resumable units of strictly lower priority, the lowest priority first, within it the one freeing the most per
    second of stop grace. Empty when it already fits or when stopping every candidate would not make it fit. With
    ``head`` (the waiting job's unit), units backfilled behind it within their hold are left out (backfill_held) unless
    the head is high priority."""
    need = wanted['budget'] + wanted['reserve'] - free
    if need <= 0:
        return []
    graces = graces or {}
    candidates = sorted((u for u, c in live.items() if resumable(c) and priority_of(c) < PRIORITIES[wanted['priority']]
                         and not (PRIORITIES[wanted['priority']] < PRIORITIES['high'] and backfill_held(c, head, now))),
                        key=lambda u: (priority_of(live[u]), -(live[u]['used'] / (graces.get(u, GRACE_MIN) + 1)),
                                       -live[u]['admitted']))
    plan, freed = [], 0
    for unit in candidates:
        plan.append(unit)
        freed += live[unit]['used'] + outstanding(live[unit], now)
        if freed >= need:
            return plan
    return []


def non_preemptible(live, wanted, count=4):
    """Running units a waiting job cannot preempt (equal or higher priority, or not resumable) that hold memory it needs,
    biggest first, with the reason: shown in ``status`` and in a refusal so the owner sees what blocks the head."""
    rows = []
    for unit, c in live.items():
        held = c['used'] + outstanding(c)
        if held < GIB:
            continue
        if not resumable(c):
            rows.append((held, unit, 'not resumable'))
        elif priority_of(c) >= PRIORITIES[wanted['priority']]:
            rows.append((held, unit, f'priority {PRIORITY_NAMES[priority_of(c)]} is not below {wanted["priority"]}'))
    return [{'unit': u, 'held_gb': round(h / GIB, 1), 'reason': why} for h, u, why in sorted(rows, reverse=True)[:count]]


def continuation_spec(original, budget):
    """A corrected accounting envelope does not change execution limits or argv."""
    spec = dict(original)
    if budget != spec['budget']:
        spec['host_max_gb'] = spec.get('host_max_gb') or spec['budget'] / GIB
        if not spec.get('cuda_budget'):
            spec['allocation_budget'] = spec.get('allocation_budget', spec['budget'])
    spec['budget'] = budget
    return spec


def requeue_spec(state, unit, now=None, containers=(), preempted=False, minimum_budget=0):
    """Put a stopped resumable unit back in the waiting queue with the spec it was launched from. ``preempted``: it
    was stopped for a waiting higher-priority job, not for its own memory: its backoff is capped at
    REQUEUE_PREEMPT_DELAY_MAX."""
    claim = state['claims'].get(unit, {})
    now = now or time.time()
    if not resumable(claim):
        return False
    if not claim.get('spec'):
        state['events'].append({'time': now, 'event': 'stopped without launch spec; owner must restart', 'unit': unit})
        return False
    spec = dict(claim['spec'])
    generation = spec.get('cancel_generation')
    if generation is not None and generation != state.get('cancel_generations', {}).get(unit, 0):
        state['events'].append({'time': now, 'event': 'continuation cancelled', 'unit': unit})
        return False
    spec = continuation_spec(spec, max(claim['budget'], minimum_budget))
    # A relaunch into memory that falls short again moments later (a learner's phases swing by tens of GB) was
    # stopped and relaunched every 2-4 minutes on 2026-11-17: back off while the unit keeps being stopped early.
    delay = REQUEUE_DELAY
    if claim.get('requeue_delay') and now - claim.get('admitted', 0) < REQUEUE_SETTLED:
        delay = min(REQUEUE_PREEMPT_DELAY_MAX if preempted else REQUEUE_DELAY_MAX, 2 * claim['requeue_delay'])
    state.setdefault('waiting', {})[unit] = {'priority': PRIORITY_NAMES[priority_of(claim)], 'since': now,
                                             'requeued': True, 'not_before': now + delay, 'delay': delay,
                                             'budget': spec['budget'], 'reserve': spec_reserve(spec, spec['budget']),
                                             'spec': spec}
    if containers:
        state['waiting'][unit]['containers'] = list(containers)
    state['events'].append({'time': now, 'event': 'requeued', 'unit': unit,
                            'budget': spec['budget'], 'previous_budget': claim['budget']})
    return True


def claim_for(spec, now=None):
    return {'budget': spec['budget'], 'class': spec['cls'], 'admitted': now or time.time(),
            'command': spec['command'], 'host_max': spec.get('host_max_gb'), 'priority': spec['priority'],
            'cuda_budget': spec.get('cuda_budget'),
            'resumable': spec['resumable'], 'spec': spec,
            **({'stop_seconds': spec['stop_seconds'], 'stop_seconds_explicit': True}
               if spec.get('stop_seconds') is not None else {}),
            **({'hold_budget': True} if spec.get('hold_budget') else {})}


def launch(spec):
    """Start the admitted job as a user unit. Its kernel OOM score follows its priority (user units cannot go below
    the user manager's own score, 100 on the DGX), so when memory really runs out the kernel takes low priority first."""
    unit, budget = spec['unit'], spec['budget']
    host_max = spec.get('host_max_gb') or budget / GIB
    subprocess.run(['systemctl', '--user', 'reset-failed', unit], capture_output=True)
    # Arguments are already an argv vector. In particular, a shell script's
    # ${local} belongs to that shell, not the systemd manager's environment.
    command = ['systemd-run', '--user', *NO_EXPAND, '--unit', unit, '-p', f'MemoryMax={int(host_max * GIB)}',
               '-p', 'MemorySwapMax=0', '-p', f'OOMScoreAdjust={PRIORITY_OOM[spec["priority"]]}',
               '-p', f'OOMPolicy={spec["oom_policy"]}',
               '--working-directory', os.path.abspath(spec['workdir']),
               '-E', f'NATLANG_CUDA_MEMORY_GB={round((spec.get("cuda_budget") or spec.get("allocation_budget", budget)) / GIB, 1)}',
               '-E', 'PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True']
    # CPU niceness does not prioritize a contended external disk. Bulk conversion
    # yields to training/source reads; recovery owners explicitly select BE2.
    if spec['priority'] == 'low' or spec.get('io_idle'):
        command += ['-p', 'IOSchedulingClass=idle']
        if spec.get('io_idle'):
            command += ['-p', 'Nice=19']
    else:
        io_priority = 0 if spec['priority'] == 'high' else 4
        command += ['-p', 'IOSchedulingClass=best-effort', '-p', f'IOSchedulingPriority={io_priority}']
    # The user manager's PATH lacks ~/.local/bin, so units got /usr/bin/node v18 (no crypto.randomUUID; ts-host scripts
    # need Node >= 22) while shells get v24 (2026-10-11). Units see the shell's toolchain (scripts/natlang_env.sh).
    launch_path = next((env[5:] for env in reversed(spec['env']) if env.startswith('PATH=')),
                       f"{os.path.expanduser('~/.local/bin')}:{os.environ.get('PATH', '/usr/bin:/bin')}")
    if not any(env.startswith('PATH=') for env in spec['env']):
        command += ['-E', f'PATH={launch_path}']
    for env in spec['env']:
        command += ['-E', env]
    # A stopped unit takes its container with it (an orphaned one held 36 GB outside the ledger): the one its command
    # names, else one named like the unit (wrapper scripts that `docker run --name <unit>`; '-' ignores none).
    container = container_name(spec['command']) or unit.removesuffix('.service')
    # --stop-seconds: a planned stop (systemctl stop) waits this long for the job to checkpoint before its container
    # is killed (a 47 GB latent+optimizer checkpoint takes minutes). Pressure stops use the same measured grace,
    # or a 90-second fallback for a high-priority experiment whose telemetry is hidden inside its container.
    if spec.get('stop_seconds') is not None:
        stop_seconds = spec['stop_seconds']
    else:
        writes = checkpoint_writes()
        stop_seconds = max(30.0, grace_seconds(unit, claim_for(spec), family_state_bytes(writes),
                                               family_write_throughput(writes)))
    command += ['-E', f'NATLANG_LEDGER_UNIT={unit}', '-p', f'TimeoutStopSec={int(stop_seconds) + 30}',
                '-p', f'ExecStopPost=-/usr/bin/docker stop -t {int(stop_seconds)} ' + ' '.join(
                    dict.fromkeys([container, *spec.get('containers', ())]))]
    executable = list(spec['command'])
    if executable and os.sep in executable[0] and not os.path.isabs(executable[0]):
        # systemd-run resolves a relative executable in its caller's directory,
        # before applying --working-directory. Honor the admitted checkout for
        # explicit paths.
        executable[0] = os.path.abspath(os.path.join(spec['workdir'], executable[0]))
    elif executable and os.sep not in executable[0]:
        # systemd resolves ExecStart's bare name using the manager's search
        # path, before the child's PATH takes effect. Resolve it here using the
        # admitted environment so a requested Node24 is not silently Node18.
        resolved = shutil.which(executable[0], path=launch_path)
        if resolved is not None:
            executable[0] = os.path.abspath(resolved)
    return subprocess.run(command + executable).returncode


def detached_waiter_command(argv, unit):
    """The systemd-run command that re-runs this `run` call as its own user unit, without --detach. A waiting `run` is
    a plain client process that refreshes its queue entry every 30 s; when the agent shell that started it ends (a
    stopped agent session), the entry expires after WAITER_TTL and the job silently never starts. A waiter unit
    survives its agent."""
    rest = list(argv)
    split = rest.index('--') if '--' in rest else len(rest)
    head = [a for a in rest[:split] if a != '--detach']
    name = unit.removesuffix('.service') + '-waiter'
    return ['systemd-run', '--user', '--quiet', '--collect', '--unit', name, *NO_EXPAND, '--working-directory', os.getcwd(),
            sys.executable, os.path.abspath(rest[0])] + head[1:] + rest[split:]


def run(args):
    if getattr(args, 'wait_exit', False) and args.resumable is not False:
        raise SystemExit('--wait-exit needs --no-resumable (a resumable unit the ledger stops is relaunched later, after '
                         'this wait has returned)')
    if getattr(args, 'detach', False):
        unit = args.unit if args.unit.endswith('.service') else args.unit + '.service'
        if not args.wait:
            raise SystemExit('--detach needs --wait (a detached waiter that is not admitted at once must keep waiting)')
        command = detached_waiter_command(sys.argv, unit)
        raise SystemExit(subprocess.call(command))
    budget = int(args.budget_gb * GIB)
    cuda_budget = int(args.cuda_budget_gb * GIB) if args.cuda_budget_gb is not None else None
    if cuda_budget is not None and cuda_budget <= 0:
        raise SystemExit('--cuda-budget-gb must be positive')
    explicit_reserve = getattr(args, 'reserve_gb', None) is not None
    reserve = int(args.reserve_gb * GIB) if explicit_reserve else default_reserve(budget)
    unit = args.unit if args.unit.endswith('.service') else args.unit + '.service'
    priority = args.priority or DEFAULT_PRIORITY[args.cls]
    deadline = time.time() + args.wait
    since = time.time()
    request_generation = None
    while True:
        measured_gpu, usage = shared_usage()  # outside the allocator lock
        with ledger() as state:
            generation = state.get('cancel_generations', {}).get(unit, 0)
            if request_generation is None:
                request_generation = generation
            elif generation != request_generation:
                # Do not remove anything: a deliberate newer run may already
                # own this unit's queue entry or admitted claim.
                raise SystemExit(f'{unit} admission request cancelled')
            gpu = measured_gpu
            free, live = headroom(state, gpu, usage)
            cuda_free = cuda_headroom(live, gpu) if cuda_budget is not None else None
            if unit in live:
                raise SystemExit(f'{unit} already holds a claim')
            learned = learned_budget(state, unit, budget)
            if learned > budget and getattr(args, 'shrunk', False):
                # launched at a reduced share of its full size (a collection during round preparation): admitted at
                # the requested budget, its MemoryMax the full size it may grow to once `resize restore` raises the
                # claim (2026-11-25 00:50: v0001 requeued at its 51 GB share was raised to the full run's 78 GB peak
                # and waited 29 GB short beside the round's data step, GPU idle)
                shrunk_max_gb = max(args.host_max_gb or 0, learned / GIB)
            elif learned > budget:
                print(json.dumps({'budget_raised_to_measured_peak_gb': round(learned / GIB, 1),
                                  'requested_gb': args.budget_gb, 'family': family(unit)}), file=sys.stderr)
                budget = learned
                if not explicit_reserve:
                    reserve = default_reserve(budget)
            waiting = state.setdefault('waiting', {})
            now = time.time()
            waiting[unit] = {'priority': priority, 'since': waiting.get(unit, {}).get('since', since), 'seen': now,
                             'budget': budget, 'reserve': reserve, 'reserve_explicit': explicit_reserve, 'cuda_budget': cuda_budget}
            order = waiting_order(state, now)
            head = order[0][0]
            # The head of the priority queue starts when it fits (the guard preempts lower units for it when real
            # headroom is short); others backfill when that cannot delay the head (may_backfill).
            resumable_job = args.resumable if args.resumable is not None else args.cls != 'service'
            backfill = None if head == unit else may_backfill(
                live, free, head, order[0][1], dict(waiting[unit], resumable=resumable_job), cuda_free)
            cuda_fits = cuda_fits_entry(waiting[unit], cuda_free)
            if may_start(order, unit, bool(backfill), fits(free, budget, reserve) and cuda_fits):
                host_max_gb = shrunk_max_gb if getattr(args, 'shrunk', False) and learned > budget else args.host_max_gb
                spec = {'unit': unit, 'budget': budget, 'host_max_gb': host_max_gb, 'cls': args.cls,
                        'cuda_budget': cuda_budget,
                        'oom_policy': args.oom_policy, 'workdir': os.path.abspath(args.workdir), 'env': args.env,
                        'stop_seconds': args.stop_seconds, 'command': args.command, 'priority': priority,
                        'resumable': args.resumable if args.resumable is not None else args.cls != 'service',
                        'hold_budget': args.hold_budget, 'reserve': reserve, 'reserve_explicit': explicit_reserve,
                        'io_idle': bool(getattr(args, 'io_idle', False)),
                        'containers': args.container, 'cancel_generation': request_generation}
                state['claims'][unit] = claim_for(spec)
                if head != unit:
                    state['claims'][unit].update(backfilled_behind=head, backfill=backfill)
                waiting.pop(unit, None)
                state['events'].append({'time': now, 'event': 'admitted', 'unit': unit, 'budget': budget,
                                        'free': free, 'priority': priority, 'waited_s': round(now - since, 1),
                                        **({'backfilled_behind': head, 'backfill': backfill} if head != unit else {})})
                break
            blockers = blocked_by(live, {'priority': priority}) + ('' if head == unit else f' (queue head: {head})')
            # A rejected immediate request must never be visible to the guard:
            # it could preempt useful work between this transaction and cleanup.
            expired = time.time() >= deadline
            if expired:
                waiting.pop(unit, None)
        if expired:
            cuda_detail = (f', {cuda_free / GIB:.1f} GiB CUDA headroom for {args.cuda_budget_gb} GiB requested'
                           if cuda_budget is not None and cuda_free is not None else
                           ', CUDA headroom unavailable' if cuda_budget is not None else '')
            raise SystemExit(f'not admitted: {free / GIB:.1f} GiB free after reservations{blockers}, '
                             f'{args.budget_gb} GiB requested, {reserve / GIB:.1f} GiB reserve{cuda_detail}')
        time.sleep(RUN_POLL_SECONDS)
    if (cuda_cache_reclaim_enabled(args, auto=priority == 'high' and cuda_budget is None)
            and mem_free() < budget + reserve and reclaimable() >= GIB):
        start_release()
    if launch(spec):
        with ledger() as state:
            state['claims'].pop(unit, None)
        raise SystemExit(1)
    print(json.dumps({'unit': unit, 'budget_gb': round(budget / GIB, 1), 'class': args.cls, 'priority': priority,
                      'free_gb': round(free / GIB, 1)}), flush=True)
    if getattr(args, 'wait_exit', False):
        raise SystemExit(wait_exit(unit))


def unit_exit(unit):
    """(finished, exit status) of a launched unit: running units are not finished; a finished one reports its main
    process's status, or 1 when systemd records another result (stopped, killed, out of memory)."""
    out = subprocess.run(['systemctl', '--user', 'show', unit, '-p', 'ActiveState', '-p', 'Result', '-p',
                          'ExecMainStatus'], capture_output=True, text=True).stdout
    fields = dict(line.split('=', 1) for line in out.splitlines() if '=' in line)
    if fields.get('ActiveState') not in ('inactive', 'failed'):
        return False, None
    status = int(fields.get('ExecMainStatus') or 0)
    return True, status if fields.get('Result', 'success') == 'success' else (status or 1)


def wait_exit(unit, poll=5.0):
    """--wait-exit: block until the launched unit ends and return its exit status, so a caller (a builder's background
    command) knows the job finished rather than started. launch() returns once systemd has started the unit, so the
    first poll already sees it."""
    while True:
        finished, status = unit_exit(unit)
        if finished:
            print(json.dumps({'unit': unit, 'exit_status': status}), flush=True)
            return status
        time.sleep(poll)


def main_command(unit):
    """argv of the unit's main process, or None."""
    pid = subprocess.run(['systemctl', '--user', 'show', '-p', 'MainPID', '--value', unit],
                         capture_output=True, text=True).stdout.strip()
    with contextlib.suppress(OSError, ValueError):
        argv = open(f'/proc/{int(pid)}/cmdline', 'rb').read().split(b'\0')
        return [a.decode() for a in argv if a] or None
    return None


def adopt(args):
    """Register a unit that is already running (started before the ledger) and raise its kill priority."""
    unit = args.unit if args.unit.endswith('.service') else args.unit + '.service'
    active, cgroup = unit_state(unit)
    if active != 'active':
        raise SystemExit(f'{unit} is not running')
    for pid in open('/sys/fs/cgroup' + cgroup + '/cgroup.procs').read().split():
        with contextlib.suppress(OSError):
            open(f'/proc/{pid}/oom_score_adj', 'w').write(str(PRIORITY_OOM[args.priority or DEFAULT_PRIORITY[args.cls]]))
    with ledger() as state:
        # Re-adopting a claimed unit keeps its command: it names the container a `docker start -a` unit is charged for.
        # A fresh adoption takes the unit's own command line, so an attached container is measured too.
        # It also keeps the admission time (the victim order) and the measured peak.
        previous = state['claims'].get(unit, {})
        command = previous.get('command')
        if not command or command == ['(adopted)']:
            command = main_command(unit) or ['(adopted)']
        state['claims'][unit] = {'budget': int(args.budget_gb * GIB), 'class': args.cls, 'adopted': True,
                                 **({'priority': args.priority} if args.priority else {}),
                                 'admitted': previous.get('admitted', time.time()), 'command': command, 'host_max': None,
                                 **{key: previous[key] for key in ('peak', 'peak_since') if key in previous},
                                 **({'hold_budget': True} if args.hold_budget else {})}
        # Re-registering a managed job must keep its restart and container ownership.
        current = state['claims'][unit]
        for key in ('resumable', 'spec', 'cuda_budget', 'stop_seconds', 'stop_seconds_explicit', 'host_max'):
            if key in previous:
                current[key] = previous[key]
        if args.priority is None and 'priority' in previous:
            current['priority'] = previous['priority']
        if fixed_claim(previous) and not getattr(args, 'release_fixed_claim', False):
            current['hold_budget'] = True
        if current.get('spec'):
            current['spec'] = {**continuation_spec(current['spec'], current['budget']), 'cls': args.cls,
                               'priority': PRIORITY_NAMES[priority_of(current)],
                               'hold_budget': current.get('hold_budget', False)}
        state['events'].append({'time': time.time(), 'event': 'adopted', 'unit': unit,
                                **({'hold_budget': True} if args.hold_budget else {}),
                                **({'fixed_claim_released': True} if getattr(args, 'release_fixed_claim', False) else {})})


def status(args):
    # Probes may wait on drivers/systemd; they must never hold the allocator lock.
    state = read_snapshot()
    gpu, usage = shared_usage(observer=True)
    free, live = headroom(state, gpu, usage)
    driver_cuda_free = cuda_free_bytes()
    cuda_free = cuda_headroom(live, gpu) if driver_cuda_free is not None else None
    queue = waiting_order(state)
    graces = {}
    plans = {}
    for position, (name, wait) in enumerate(queue):
        plans[name] = preemption_plan(live, free, wait, graces, head=name)
    claims = {u: {'class': c['class'], 'priority': PRIORITY_NAMES[priority_of(c)],
                  'budget_gb': round(c['budget'] / GIB, 1), 'used_gb': round(c['used'] / GIB, 1),
                  'peak_gb': round(c.get('peak', 0) / GIB, 1), 'reserved_gb': round(outstanding(c) / GIB, 1),
                  'resumable': resumable(c), 'gpu': bool(c.get('gpu')),
                  **({'cuda_budget_gb': round(c['cuda_budget'] / GIB, 1)} if c.get('cuda_budget') else {}),
                  **({'fixed_claim': True} if fixed_claim(c) else {}),
                  **({'backfilled_behind': c['backfilled_behind'], 'backfill': c.get('backfill') or 'legacy'}
                     if c.get('backfilled_behind') else {}),
                  'command': shlex.join(c['command'])[:160]} for u, c in live.items()}
    head_lending = {}
    if queue and conservative_backfill() and head_blocked(live, free, queue[0][1], queue[0][0], cuda_free):
        name, wait = queue[0]
        head_lending = {'lent_gb': round(sum(c['budget'] for c in lent_to_backfill(live, name, wait).values()) / GIB, 1),
                        'backfill_allowance_gb': round(max(0, backfill_allowance(live, free, name, wait)) / GIB, 1)}
    print(json.dumps({'available_gb': round(mem_available() / GIB, 1), 'headroom_gb': round(free / GIB, 1),
                      'orphans_gb': {str(pid): round(size / GIB, 1) for pid, size in orphans(live, gpu).items()},
                      **({'driver_cuda_free_gb': round(driver_cuda_free / GIB, 1),
                          'cuda_headroom_gb': round(cuda_free / GIB, 1)} if cuda_free is not None else {}),
                      'claims': claims,
                      'waiting': [{'position': n + 1, 'unit': name, 'priority': w['priority'],
                                   'budget_gb': round(w['budget'] / GIB, 1),
                                   'reserve_gb': round(w['reserve'] / GIB, 1),
                                   'need_gb': round((w['budget'] + w['reserve']) / GIB, 1),
                                   'fits_now': fits(free, w['budget'], w['reserve']) and cuda_fits_entry(w, cuda_free),
                                   'shortfall_gb': round(max(0, w['budget'] + w['reserve'] - free) / GIB, 1),
                                   'requeued': bool(w.get('requeued')),
                                   'waiting_s': round(time.time() - w['since']) if w.get('since') else None,
                                   **({'cuda_budget_gb': round((w.get('cuda_budget') or w.get('spec', {}).get('cuda_budget')) / GIB, 1),
                                       'cuda_fits': cuda_fits_entry(w, cuda_free)}
                                      if w.get('cuda_budget') or w.get('spec', {}).get('cuda_budget') else {}),
                                   'would_preempt': plans[name],
                                   'blocked_by': non_preemptible(live, w),
                                   **({'cannot_fit': why} if (why := unreachable(live, free, w)) else {}),
                                   **(head_lending if n == 0 else {})}
                                  for n, (name, w) in enumerate(queue)],
                      'backfill_mode': 'conservative' if conservative_backfill() else 'legacy',
                      'backfilled': sorted(u for u, c in live.items() if c.get('backfilled_behind'))}, indent=2))

def cancel(args):
    """Drop a waiting or requeued entry from the queue (a stale bench, test or duplicate waiter)."""
    unit = args.unit if args.unit.endswith('.service') else args.unit + '.service'
    waiter = unit.removesuffix('.service') + '-waiter.service'
    loaded = subprocess.run(['systemctl', '--user', 'show', waiter, '-p', 'LoadState', '--value'],
                            capture_output=True, text=True)
    if loaded.stdout.strip() == 'loaded':
        # Stop the renewing client before removing its entry; otherwise its next
        # admission poll silently restores the cancelled request. The execution
        # unit has its own cgroup and is deliberately left alone.
        subprocess.run(['systemctl', '--user', 'stop', waiter], check=True,
                       capture_output=True, text=True)
    elif loaded.returncode and loaded.stdout.strip() != 'not-found':
        raise RuntimeError('cannot inspect detached waiter: ' + loaded.stderr.strip())
    with ledger() as state:
        generations = state.setdefault('cancel_generations', {})
        generations[unit] = generations.get(unit, 0) + 1
        entry = state.get('waiting', {}).pop(unit, None)
        if entry is not None:
            state['events'].append({'time': time.time(), 'event': 'cancelled', 'unit': unit,
                                    'requeued': bool(entry.get('requeued'))})
    print(json.dumps({'unit': unit, 'cancelled': entry is not None}))
    return 0 if entry is not None else 1


YIELD_FACTOR = 1.1   # a yielding unit's claim: its measured use times this (it is shrinking, not growing)


def yield_claim(claim, used, factor=YIELD_FACTOR):
    """Lower a running claim to ``used`` x ``factor`` (never raise it) for a unit that is shrinking in place (an
    elastic collection giving up slots to a waiting job): its unspent budget stops reserving room it is releasing, so
    the job is admitted beside it instead of preempting it. The budget before the first yield is kept
    (``unyielded_budget``) for ``restore_claim``. Returns the new budget."""
    claim.setdefault('unyielded_budget', claim['budget'])
    claim['budget'] = max(GIB, min(claim['budget'], int(used * factor)))
    return claim['budget']


def restore_claim(claim, full=None):
    """Undo ``yield_claim``: the budget before the yield, ``full`` (the full-size claim of a unit launched already
    shrunk), or what the guard raised it to since, whichever is largest."""
    claim['budget'] = max(claim['budget'], claim.pop('unyielded_budget', 0), int(full or 0))
    return claim['budget']


def resize(args):
    """``yield``: lower the unit's claim to its measured use (``yield_claim``); ``restore``: back to its budget before
    the yield (``restore_claim``). Accounting only: MemoryMax is not changed."""
    unit = args.unit if args.unit.endswith('.service') else args.unit + '.service'
    with ledger() as state:
        claim = state['claims'].get(unit)
        if claim is None:
            print(json.dumps({'unit': unit, 'claim': None}))
            return 1
        before = claim['budget']
        if args.mode == 'yield':
            used = unit_usage(unit, gpu_usage(), claim.get('command'), claim.get('spec', {}).get('containers') or (),
                              cuda_separate=bool(claim.get('cuda_budget')))
            if used is None:
                print(json.dumps({'unit': unit, 'running': False}))
                return 1
            after = yield_claim(claim, used)
        else:
            full = getattr(args, 'budget_gb', None)
            used, after = None, restore_claim(claim, int(full * GIB) if full else None)
        state['events'].append({'time': time.time(), 'event': f'claim {args.mode}', 'unit': unit, 'budget_before': before,
                                'budget': after, **({'used': used} if used is not None else {})})
    print(json.dumps({'unit': unit, 'mode': args.mode, 'budget_gb': round(after / GIB, 1),
                      'before_gb': round(before / GIB, 1)}))
    return 0


def admissible(budget_gb, reserve_gb=None, state_path=None):
    """Whether a job of ``budget_gb`` would be admitted now by real headroom (``fits``: MemAvailable minus what running
    claims still reserve, the reserve left), read without the allocator lock; False when the ledger is unreadable."""
    try:
        state = read_snapshot(state_path)
    except (OSError, ValueError):
        return False
    state.setdefault('claims', {})
    gpu, usage = shared_usage()
    free, _ = headroom(state, gpu, usage)
    budget = int(budget_gb * GIB)
    return fits(free, budget, int(reserve_gb * GIB) if reserve_gb is not None else default_reserve(budget))


def reset_peak(args):
    """Clear (or set, with --to-gb) a family's learned peak, e.g. after a memory leak was fixed."""
    with ledger() as state:
        peaks = state.setdefault('family_peaks', {})
        before = peaks.get(args.family)
        if args.to_gb is None:
            peaks.pop(args.family, None)
        else:
            peaks[args.family] = int(args.to_gb * GIB)
        state['events'].append({'time': time.time(), 'event': 'reset-peak', 'family': args.family,
                                'from_gb': None if before is None else round(before / GIB, 1), 'to_gb': args.to_gb})
    print(json.dumps({'family': args.family, 'from_gb': None if before is None else round(before / GIB, 1), 'to_gb': args.to_gb}))


def victim(live, floor_breached, overshoot, pressure=None, grace=None, emergency=False):
    """The unit to stop, only under memory pressure (available below twice the floor; ``pressure`` defaults to
    ``floor_breached``): first the unit most over its budget by the overshoot factor, then, below the floor, the
    lowest-priority newest. A unit over its budget while memory is plentiful is not stopped (the guard raises its
    budget to what it uses instead): over 3 days, 7 of 9 over-budget stops happened with >20 GB still available,
    so they protected nothing and cost the work. The floor stops units to protect the others: the sole remaining
    unit within its budget times the overshoot is stopped only in an ``emergency`` (available below the emergency level), 2026-10-30:
    the floor stopped every low unit, freeing nothing, then the RL runner at 110 of its 112 GB budget with 9.9 GiB
    still available."""
    pressure = floor_breached if pressure is None else pressure
    over = [(c['used'] / c['budget'], u) for u, c in live.items() if c['used'] > c['budget'] * overshoot]
    if over and (pressure or floor_breached):
        return max(over)[1], 'over budget under memory pressure'
    # A unit using under STOP_MIN_RELIEF frees nothing a floor breach needs (2026-11-16: the floor stopped the 66 MB
    # dashboard collector, which is not requeued, and the page went stale for an hour); it is never a floor victim.
    live = {u: c for u, c in live.items() if c['used'] >= STOP_MIN_RELIEF}
    if floor_breached and not emergency and len(live) == 1 and all(c['used'] <= c['budget'] * overshoot for c in live.values()):
        return None, None
    if floor_breached and live:
        # Class priority first; within a class, the unit freeing the most memory per second of stop grace (small,
        # stateless jobs such as tests and probes before big long-running trainers), then the newest.
        grace = grace or {}
        return max(live, key=lambda u: (-priority_of(live[u]), CLASSES[live[u]['class']],
                                        live[u]['used'] / (grace.get(u, GRACE_MIN) + 1),
                                        live[u]['admitted'])), 'free memory below floor'
    return None, None


def escalation(pending, now, available, emergency, active):
    """What the guard does with a graceful stop in progress: ``done`` when the unit has exited, ``kill`` when the
    victim's grace has run out or available memory fell below the emergency level, else ``wait`` (the victim is
    writing its checkpoint)."""
    if not active:
        return 'done'
    if available < emergency:
        return 'kill'
    if now >= pending['deadline']:
        return 'kill'
    return 'wait'


def graceful_stop_pending(pending):
    """Whether a victim is still writing checkpoint state under its graceful-stop deadline.

    A victim that has already received SIGKILL no longer needs to serialize with a
    second preemption. Keep watching and sweeping that unit, but let the guard
    remeasure actual headroom and continue making progress for the queue head.
    """
    return any(not item.get('killed') for item in pending.values())


def unit_containers(unit, command=None, extra=(), cgroup=None):
    """Every docker container a unit runs: named by its command, recorded at launch (``run --container``), named in the
    command line of a docker client inside its cgroup (a wrapper script's ``docker run --rm --name X``), or named like the
    unit. Stopping the unit only ends the client (and a shell waiting on its foreground client runs its trap only after
    that client exits), so the containers must be stopped by name."""
    names = [container_name(command), *as_list(extra or ()), unit.removesuffix('.service')]
    if cgroup is None:
        _, cgroup = unit_state(unit)
    if cgroup:
        with contextlib.suppress(OSError, ValueError):
            for pid in open('/sys/fs/cgroup' + cgroup + '/cgroup.procs').read().split():
                with contextlib.suppress(OSError):
                    text = open(f'/proc/{pid}/cmdline', 'rb').read().replace(b'\0', b' ').decode(errors='replace')
                    names.append(container_name(text))
    return list(dict.fromkeys(n for n in names if n))


def container_running(name):
    try:
        out = subprocess.run(['docker', 'inspect', '-f', '{{.State.Running}}', name], capture_output=True, text=True)
    except FileNotFoundError:
        # The ledger also manages pure systemd jobs on machines without Docker.
        return False
    return out.stdout.strip() == 'true'


def as_list(containers):
    return [containers] if isinstance(containers, str) else list(containers)


def stop_containers(containers, seconds=10):
    """Stop (not wait for) every named container still running: a preempted unit's work must free its memory, and a
    requeued unit must not start a duplicate beside an orphan."""
    for name in as_list(containers):
        if container_running(name):
            subprocess.Popen(['docker', 'stop', '-t', str(seconds), name], stderr=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL)


def terminate(unit, container, *, all_processes=False):
    """Ask a unit's job to checkpoint and exit: SIGTERM to the container's main process (``docker kill -s TERM``
    does not stop the container itself) and to the unit's owner. Its children must remain alive for checkpointing."""
    for name in as_list(container):
        subprocess.Popen(['docker', 'kill', '--signal', 'SIGTERM', name], stderr=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL)
    subprocess.run(['systemctl', '--user', 'kill', '--signal=SIGTERM',
                    '--kill-whom=all' if all_processes else '--kill-whom=main', unit])


def process_start(pid):
    """Start time (clock ticks since boot, ``/proc/<pid>/stat`` field 22) of a live non-zombie process, else None.
    With the pid it identifies the process, so a reused pid is never mistaken for the original."""
    try:
        stat = open(os.path.join(PROC, str(pid), 'stat')).read()
        fields = stat[stat.rindex(')') + 2:].split()
        return None if fields[0] in ('Z', 'X') else int(fields[19])
    except (OSError, ValueError, IndexError):
        return None


def unit_processes(unit):
    """{pid: start time} of the processes in the unit's cgroup now ({} once it is gone)."""
    cgroup = unit_state(unit)[1]
    try:
        pids = [int(p) for p in open('/sys/fs/cgroup' + cgroup + '/cgroup.procs').read().split()] if cgroup else []
    except OSError:
        return {}
    return {pid: start for pid in pids if (start := process_start(pid)) is not None}


def sweep_survivors(unit, recorded):
    """SIGKILL every recorded process of a stopped unit that is still alive after the unit ended (2026-10-30: an RL
    controller and its 97 GB learner outlived lfm3-rl-alt-2, reparented to user@1000.service, and held CUDA memory the
    cgroup accounting cannot see). Returns the pids killed; each is logged to the journal via stdout."""
    killed = []
    for pid, start in recorded.items():
        if process_start(pid) == start:
            with contextlib.suppress(OSError):
                os.kill(pid, signal.SIGKILL)
                killed.append(pid)
                print(json.dumps({'survivor_killed': pid, 'unit': unit}), flush=True)
    return killed


def orphans(live, gpu, min_bytes=2 * GIB):
    """Large processes (RSS or CUDA memory) belonging to no live unit and no container: what a stopped unit left
    behind, invisible to the ledger's claims. {pid: bytes}."""
    found = {}
    for entry in os.listdir(PROC):
        if not entry.isdigit():
            continue
        pid = int(entry)
        try:
            rss = int(open(os.path.join(PROC, entry, 'statm')).read().split()[1]) * os.sysconf('SC_PAGE_SIZE')
            cgroup = open(os.path.join(PROC, entry, 'cgroup')).read()
        except (OSError, ValueError, IndexError):
            continue
        size = rss + gpu.get(pid, 0)
        if size >= min_bytes and 'user@' in cgroup and 'docker-' not in cgroup \
                and not any(f'/{unit}' in cgroup for unit in live):
            found[pid] = size
    return found


def forget_failure(unit):
    """A preempted (requeued) unit is a planned, resumable stop, not a failure: clear the failed state its SIGTERM exit
    code or the kill after its grace left (a render preempted seconds after launch showed up as a failed unit)."""
    subprocess.run(['systemctl', '--user', 'reset-failed', unit], capture_output=True)


def kill(unit, container):
    for name in as_list(container):
        subprocess.Popen(['docker', 'kill', name], stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    subprocess.run(['systemctl', '--user', 'kill', '--signal=SIGKILL', '--kill-whom=all', unit])
    subprocess.Popen(['systemctl', '--user', 'stop', unit], stderr=subprocess.DEVNULL)


def checkpoint_writes(path=None, limit=2000):
    path = path or CHECKPOINT_WRITES
    try:
        lines = open(path).read().splitlines()[-limit:]
    except OSError:
        return []
    rows = []
    for line in lines:
        try:
            rows.append(json.loads(line))
        except ValueError:
            continue
    return rows


def family_state_bytes(writes):
    """The largest recent checkpoint each job family wrote (per family of the writing unit)."""
    sizes = {}
    for row in writes:
        if row.get('unit'):
            name = family(row['unit'] if row['unit'].endswith('.service') else row['unit'] + '.service')
            sizes[name] = max(sizes.get(name, 0), int(row.get('bytes', 0)))
    return sizes


def write_throughput(writes):
    """Median measured bytes per second of large writes (>= 256 MiB; small ones are dominated by latency)."""
    rates = sorted(row['bytes'] / row['seconds'] for row in writes
                   if row.get('bytes', 0) >= 256 << 20 and row.get('seconds', 0) > 0)
    return rates[len(rates) // 2] if rates else DEFAULT_THROUGHPUT


FAMILY_RATE_WINDOW = 5   # a family's own most recent large writes: its device and write path as they are now


def family_write_throughput(writes):
    """{family: median rate of its last FAMILY_RATE_WINDOW large writes, None: the all-writer median}. A family's own
    writes say where its state actually goes (2026-11-18: GRPO states moved from the HDD, ~60 MB/s, to the NVMe first,
    checkpoint_offload.staged_write); the all-writer median is the fallback for a family that never wrote one."""
    rates = {}
    for row in writes:
        if row.get('unit') and row.get('bytes', 0) >= 256 << 20 and row.get('seconds', 0) > 0:
            name = family(row['unit'] if row['unit'].endswith('.service') else row['unit'] + '.service')
            rates.setdefault(name, []).append(row['bytes'] / row['seconds'])
    out = {name: sorted(values[-FAMILY_RATE_WINDOW:])[len(values[-FAMILY_RATE_WINDOW:]) // 2]
           for name, values in rates.items()}
    out[None] = write_throughput(writes)
    return out


def grace_seconds(unit, claim, sizes, throughput):
    """Seconds a stopping unit gets to write its full state: explicit ``stop_seconds``, else its family's measured
    checkpoint size over the measured throughput (``throughput``: bytes/s, or ``family_write_throughput``'s map)."""
    if claim.get('stop_seconds_explicit'):
        return float(claim['stop_seconds'])
    state = sizes.get(family(unit), 0)
    if isinstance(throughput, dict):
        throughput = throughput.get(family(unit)) or throughput[None]
    if state:
        return max(GRACE_MIN, GRACE_SLACK + GRACE_MARGIN * state / throughput)
    if claim.get('class') == 'experiment' and priority_of(claim) >= PRIORITIES['high']:
        return UNMEASURED_HIGH_EXPERIMENT_GRACE
    return GRACE_MIN


def guard(args):
    floor = int(args.floor_gb * GIB)
    emergency = int(getattr(args, 'emergency_gb', EMERGENCY_GB) * GIB)
    stopped = {}
    pending = {}  # unit -> {'deadline', 'container'}: graceful stops in progress
    warned = {}  # head -> time of its last 'cannot fit' event
    next_release, retry_release, release, release_started = 0, 0, None, 0
    reclaim_cuda_cache = cuda_cache_reclaim_enabled(args)
    while True:
        # CUDA allocates only from MemFree, and the warm-up's memory preflight refuses an update when MemFree is
        # short: release clean page cache well above the floor, one walk at a time, at idle I/O priority, and only
        # when there is cache worth dropping (MemFree is also short when jobs simply use it). A walk takes minutes on
        # the external disk: after one that freed little, normally wait half an hour. If physical free memory
        # falls below the floor while available memory remains ample, CUDA cannot use that cache: retry after
        # the usual successful-release pause instead. Never overlap walks or shorten a stuck walk's recovery.
        if release is not None and release.poll() is None and time.time() - release_started > 2 * RELEASE_SECONDS:
            # Stuck (uncommitted I/O on a slow disk): abandon it. The kill is best effort, and its lock lapses by itself.
            with contextlib.suppress(OSError):
                release.kill()
            next_release = time.time() + 300
            retry_release = next_release
            release = None
        if release is not None and release.poll() is not None:
            try:
                result = json.loads(release.communicate()[0] or '{}')
                gained = (result.get('free_after_gb', 0) - result.get('free_before_gb', 0)) * GIB
            except (ValueError, AttributeError):
                gained = 0
            next_release = time.time() + (60 if gained >= GIB else 1800)
            retry_release = time.time() + 60
            release = None
        if reclaim_cuda_cache and release is None:
            physical_free = mem_free()
            urgent_cache = physical_free < floor and mem_available() >= 2 * floor
            release_due = time.time() >= next_release or (urgent_cache and time.time() >= retry_release)
            if physical_free < 2 * floor and release_due and reclaimable() >= 2 * GIB:
                release = start_release()
                release_started = time.time()
                if release is None:
                    next_release = retry_release = release_started + 60
        measured_gpu, usage = shared_usage(force=True)  # measured outside the allocator lock
        with ledger() as state:
            gpu = measured_gpu
            all_live = live_claims(state, gpu, usage) if usage else live_claims(state, gpu)
            live = {u: c for u, c in all_live.items() if time.time() - stopped.get(u, 0) > 60}
            available = mem_available()
            free = available - sum(outstanding(c) for c in all_live.values())
            cuda_free = cuda_headroom(all_live, gpu)
            writes = checkpoint_writes()
            sizes, throughput = family_state_bytes(writes), family_write_throughput(writes)
            graces = {name: grace_seconds(name, state['claims'].get(name, {}), sizes, throughput) for name in live}
            unit, reason = victim(live, available < floor, args.overshoot, pressure=available < 2 * floor, grace=graces,
                                  emergency=available < emergency)
            for name, claim in live.items():  # overshoot without pressure: the budget becomes what it uses
                if not unit and claim['used'] > claim['budget'] * args.overshoot and name in state['claims']:
                    raised = int(claim['used'] * 1.1)
                    state['claims'][name]['budget'] = raised
                    state['events'].append({'time': time.time(), 'event': 'budget raised', 'unit': name,
                                            'used': claim['used'], 'budget': raised, 'available': available})
            if graceful_stop_pending(pending):
                # One graceful stop at a time: while a victim checkpoints, the guard watches it instead of picking
                # another (cache release above continues).
                unit, reason = None, None
            to_launch = None
            prune_stale_waiting(state)
            queue = waiting_order(state)
            if queue and not graceful_stop_pending(pending):
                head, wanted = queue[0]
                backfill = None
                if not unit and not fits(free, wanted['budget'], wanted['reserve']) and cuda_fits_entry(wanted, cuda_free):
                    # A waiting higher priority job: stop the lowest priority resumable units (one graceful stop at a
                    # time; the next cycle re-plans with what that stop freed).
                    plan = preemption_plan({u: c for u, c in live.items() if u not in stopped or
                                            time.time() - stopped[u] > 60}, free, wanted, graces, head=head)
                    if plan:
                        unit, reason = plan[0], f'preempted for {head} ({wanted["priority"]})'
                why = None if unit or fits(free, wanted['budget'], wanted['reserve']) else \
                    unreachable(live, free, wanted, available)
                if why and PRIORITIES[wanted['priority']] >= PRIORITIES['high'] \
                        and time.time() - warned.get(head, 0) > UNREACHABLE_WARN_SECONDS:
                    warned[head] = time.time()
                    state['events'].append({'time': time.time(), 'event': 'head cannot fit', 'unit': head, **why})
                    print(json.dumps({'head_cannot_fit': head, **why}), flush=True)
                if not unit and (not fits(free, wanted['budget'], wanted['reserve']) or
                                 not cuda_fits_entry(wanted, cuda_free)):
                    # Nothing to preempt for the head (or its blockers are protected): relaunch the first requeued unit
                    # behind it that may backfill now instead of leaving the room idle.
                    for name, entry in queue[1:]:
                        if not (entry.get('requeued') and time.time() >= entry['not_before']):
                            continue
                        kind = may_backfill(all_live, free, head, wanted,
                                            dict(entry, resumable=entry.get('spec', {}).get('resumable', True)), cuda_free)
                        if kind:
                            backfill = (name, entry)
                            break
                if not unit and plan_launch(state, head, wanted, backfill, free, cuda_free):
                    behind = head
                    head, wanted = backfill if backfill else (head, wanted)
                    continued_spec = continuation_spec(wanted['spec'], wanted['budget'])
                    state['claims'][head] = claim_for(continued_spec)
                    if wanted.get('delay'):
                        state['claims'][head]['requeue_delay'] = wanted['delay']
                    if backfill:
                        state['claims'][head].update(backfilled_behind=behind, backfill=kind)
                    state['waiting'].pop(head)
                    state['events'].append({'time': time.time(), 'event': 'relaunched', 'unit': head, 'free': free,
                                            **({'backfilled_behind': behind, 'backfill': kind} if backfill else {})})
                    to_launch = continued_spec
            command = state['claims'].get(unit, {}).get('command') if unit else None
            state_claim_containers = state['claims'].get(unit, {}).get('spec', {}).get('containers', ()) if unit else ()
            containers = unit_containers(unit, command, state_claim_containers) if unit else []
            requeued = False
            if unit and (reason.startswith('preempted') or reason.startswith('free memory below floor')
                         or reason == 'over budget under memory pressure'):
                requeued = requeue_spec(state, unit, containers=containers,  # back when room returns
                                        preempted=reason.startswith('preempted'),
                                        minimum_budget=int(live[unit]['used'] * 1.1)
                                        if reason == 'over budget under memory pressure' else 0)
            grace = graces.get(unit, GRACE_MIN) if unit else 0
            if unit:
                state['events'].append({'time': time.time(), 'event': 'stopped', 'unit': unit, 'reason': reason,
                                        'grace': round(grace, 1),
                                        'used': live[unit]['used'], 'budget': live[unit]['budget'],
                                        'available': mem_available()})
        if to_launch and launch(to_launch):
            with ledger() as state:
                state['claims'].pop(to_launch['unit'], None)
                state['events'].append({'time': time.time(), 'event': 'relaunch failed', 'unit': to_launch['unit']})
        if unit:
            print(json.dumps({'stopped': unit, 'reason': reason, 'used_gb': round(live[unit]['used'] / GIB, 1)}),
                  flush=True)
            # Killing a `docker start -a NAME` unit only detaches its client; the container keeps running and keeps
            # its memory. Signal the job inside, then give it its grace to write its full state.
            container = containers
            if getattr(args, 'terminate_cgroup', False):
                terminate(unit, container, all_processes=True)
            else:
                terminate(unit, container)
            pending[unit] = {'deadline': time.time() + grace, 'container': container, 'requeued': requeued,
                             'pids': unit_processes(unit)}
            stopped[unit] = time.time()
        for name in list(pending):
            active = unit_state(name)[0] in ('active', 'activating', 'deactivating')
            if active:
                pending[name]['pids'].update(unit_processes(name))  # children forked during the grace count too
            if pending[name].get('killed'):
                # Killed: watch it until it has ended, so a requeued unit's stop is cleared below (bounded wait).
                action = 'wait' if active and time.time() < pending[name]['deadline'] + 60 else 'done'
            else:
                action = escalation(pending[name], time.time(), mem_available(), emergency, active)
            if action == 'wait':
                continue
            if action == 'kill':
                kill(name, pending[name]['container'])
                with ledger() as state:
                    state['events'].append({'time': time.time(), 'event': 'killed after grace', 'unit': name,
                                            'available': mem_available(),
                                            'reason': 'emergency' if mem_available() < emergency else 'grace over'})
                pending[name]['killed'] = True
                continue
            stop_containers(pending[name]['container'])  # the unit ended; a detached container may live on
            sweep_survivors(name, pending[name]['pids'])  # and so may processes that escaped its cgroup kill
            if pending[name].get('requeued'):
                forget_failure(name)
            pending.pop(name)
        if args.once:
            return
        time.sleep(args.interval)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='action', required=True)
    r = sub.add_parser('run', help='admit and launch a job')
    r.add_argument('--unit', required=True)
    r.add_argument('--budget-gb', type=float, required=True, help='host plus CUDA memory the job may use')
    r.add_argument('--host-max-gb', type=float, default=None, help='MemoryMax for host memory (default: the budget)')
    r.add_argument('--cuda-budget-gb', type=float, default=None,
                   help='discrete GPU VRAM envelope, separate from the host --budget-gb claim; omit on unified memory')
    r.add_argument('--cuda-cache-reclaim', action=argparse.BooleanOptionalAction, default=None,
                   help='release cache before launch when physical memory is low (default: high-priority GB10 jobs)')
    r.add_argument('--oom-policy', choices=['stop', 'continue', 'kill'], default='stop',
                   help='when the kernel kills a process of the unit for memory: stop the unit (default), or continue '
                        '(a runner of many child processes, such as a test runner, records the kill and goes on)')
    r.add_argument('--class', dest='cls', choices=sorted(CLASSES), default='experiment')
    r.add_argument('--priority', choices=sorted(PRIORITIES, key=PRIORITIES.get),
                   help='high: training and GPU end-to-end runs; medium: smokes and evals; low: data generation, rendering, '
                        'check-main and other CPU jobs (default: medium, services high). Higher waits ahead, preempts '
                        'lower resumable units, is stopped last under pressure and gets a lower kernel OOM score')
    r.add_argument('--resumable', action=argparse.BooleanOptionalAction, default=None,
                   help='the command resumes from its own checkpoints, so the ledger may stop it for a higher priority job '
                        'or under pressure and relaunch it from the queue (default: yes except services)')
    r.add_argument('--reserve-gb', type=float, default=None,
                   help='free memory that must remain after admission (default: DGX GB10 15 GiB; other machines quarter budget, 1-8 GiB)')
    r.add_argument('--wait', type=float, default=0, help='seconds to wait for admission')
    r.add_argument('--detach', action='store_true',
                   help='wait for admission in its own user unit (<unit>-waiter) instead of this process, so the queue '
                        'entry survives the end of the calling shell or agent session; needs --wait. Output goes to the '
                        'journal of that unit')
    r.add_argument('--wait-exit', action='store_true',
                   help='after launch, wait until the unit ends and exit with its status (with --no-resumable): a '
                        'background command then completes when the job has finished, not when it started')
    r.add_argument('--shrunk', action='store_true',
                   help='the job starts at a reduced share of its full size and restores its claim later (resize '
                        'restore): admit it at --budget-gb, not the family\'s learned peak (which stays its MemoryMax)')
    r.add_argument('--hold-budget', '--fixed-claim', action='store_true',
                   help='always count the whole unspent budget, even after the job settles (working set grows later)')
    r.add_argument('--io-idle', action='store_true',
                   help='launch with IOSchedulingClass=idle and Nice=19 even at higher memory priority')
    r.add_argument('--stop-seconds', type=float, default=None,
                   help='seconds the job gets to write its full state when stopped (planned or by the guard); default: '
                        'its family\'s measured checkpoint size over the measured write throughput')
    r.add_argument('--container', action='append', default=[],
                   help='name of a docker container the job runs outside the unit (repeatable); stopped with the unit. '
                        'Containers named by `docker run --name` in the command or its wrapper script are found anyway')
    r.add_argument('--workdir', default='.')
    r.add_argument('--env', action='append', default=[])
    r.add_argument('command', nargs=argparse.REMAINDER)
    a = sub.add_parser('adopt', help='register an already running unit')
    a.add_argument('--unit', required=True)
    a.add_argument('--budget-gb', type=float, required=True)
    a.add_argument('--class', dest='cls', choices=sorted(CLASSES), default='experiment')
    a.add_argument('--priority', choices=sorted(PRIORITIES, key=PRIORITIES.get))
    adoption_claim = a.add_mutually_exclusive_group()
    adoption_claim.add_argument('--hold-budget', '--fixed-claim', action='store_true', help='always count the whole unspent budget')
    adoption_claim.add_argument('--release-fixed-claim', action='store_true',
                               help='switch to normal measured-headroom accounting; does not change MemoryMax')
    sub.add_parser('status')
    c = sub.add_parser('cancel', help='drop a waiting or requeued entry from the queue')
    c.add_argument('--unit', required=True)
    rs = sub.add_parser('resize', help='yield: lower a shrinking unit\'s claim to its measured use; restore: undo')
    rs.add_argument('--unit', required=True)
    rs.add_argument('mode', choices=['yield', 'restore'])
    rs.add_argument('--budget-gb', type=float, help='restore: at least this full-size claim (a unit launched shrunk)')
    rp = sub.add_parser('reset-peak', help="clear or set a family's learned peak (admission claims 1.1x it)")
    rp.add_argument('--family', required=True)
    rp.add_argument('--to-gb', type=float, default=None)
    sub.add_parser('release-cache', help='drop clean page cache of large files under the data roots')
    g = sub.add_parser('guard', help='enforce budgets and the free-memory floor')
    g.add_argument('--terminate-cgroup', action='store_true',
                   help='diagnostic opt-out: send graceful TERM to all children instead of only the checkpoint owner')
    g.add_argument('--cuda-cache-reclaim', action=argparse.BooleanOptionalAction, default=None,
                   help='release cache when physical memory is low (default: GB10 only)')
    g.add_argument('--floor-gb', type=float, default=8)
    g.add_argument('--overshoot', type=float, default=1.15)
    g.add_argument('--interval', type=float, default=5)
    g.add_argument('--emergency-gb', type=float, default=EMERGENCY_GB,
                   help='below this available memory a stopping unit is killed at once (no checkpoint grace)')
    g.add_argument('--once', action='store_true')
    args = parser.parse_args()
    if args.action == 'run':
        if args.command[:1] == ['--']:
            args.command = args.command[1:]
        if not args.command:
            parser.error('run needs a command after --')
    {'run': run, 'adopt': adopt, 'status': status, 'guard': guard, 'cancel': cancel, 'reset-peak': reset_peak,
     'resize': resize,
     'release-cache': lambda _: print(json.dumps(release_cache()))}[args.action](args)


if __name__ == '__main__':
    sys.exit(main())
