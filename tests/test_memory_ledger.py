import importlib.util
from pathlib import Path
from types import SimpleNamespace

SPEC = importlib.util.spec_from_file_location('memory_ledger', Path(__file__).resolve().parents[1] / 'scripts/memory_ledger.py')
ledger = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ledger)
GIB = 2**30
REAL_BALLOON_RECLAIM = ledger.balloon_reclaim
REAL_HAS_GB10 = ledger.has_gb10


import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def no_real_machine_effects(monkeypatch, tmp_path):
    """Tests never touch real memory state: the balloon and systemd/docker calls fail loudly unless a test stubs them."""
    from types import SimpleNamespace
    # Never the real ledger or its shared usage cache (tests that need a ledger file set their own STATE).
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'default-ledger' / 'memory-ledger.json'))
    # Mocking ledger.time.sleep/time must not change the process-wide time
    # module used by unrelated test threads and subprocess timeout polling.
    monkeypatch.setattr(ledger, 'time', SimpleNamespace(**vars(ledger.time)))
    def refuse(*_args, **_kwargs):
        raise AssertionError('a ledger test reached the real machine (balloon_reclaim)')
    monkeypatch.setattr(ledger, 'balloon_reclaim', refuse)
    monkeypatch.setattr(ledger, 'has_gb10', lambda: False)
    monkeypatch.setenv('NATLANG_MACHINE_TOML', str(tmp_path / 'machine.toml'))
    ledger.dgx_reserve_required.cache_clear()


def claim(cls, budget, used, admitted):
    return {'class': cls, 'budget': budget * GIB, 'used': used * GIB, 'admitted': admitted}


def test_over_budget_unit_is_stopped_first_only_under_memory_pressure():
    live = {'a.service': claim('experiment', 8, 4, 1), 'b.service': claim('collection', 4, 6, 2)}
    assert ledger.victim(live, False, 1.15, pressure=True) == ('b.service', 'over budget under memory pressure')
    assert ledger.victim(live, False, 1.15, pressure=False) == (None, None)  # plenty of memory: keep the work
    assert ledger.victim(live, True, 1.15) == ('b.service', 'over budget under memory pressure')


def test_admission_learns_each_job_familys_measured_peak(monkeypatch):
    # Exercise learned admission independently of the runner's physical RAM;
    # the production policy caps learned peaks below its host reserve.
    monkeypatch.setattr(ledger, 'mem_total', lambda: 64 * GIB)
    assert ledger.family('natlang-mellum-qat-test-210556.service') == 'natlang-mellum-qat-test'
    assert ledger.family('natlang-maple-reg-c224705.service') == 'natlang-maple-reg'
    state = {'family_peaks': {'natlang-mellum-qat-test': 10 * GIB}}
    assert ledger.learned_budget(state, 'natlang-mellum-qat-test-999999.service', 4 * GIB) == 11 * GIB
    assert ledger.learned_budget(state, 'natlang-other.service', 4 * GIB) == 4 * GIB


def test_floor_breach_stops_the_lowest_priority_newest_unit():
    live = {'old.service': claim('experiment', 8, 4, 1), 'new.service': claim('experiment', 8, 4, 5),
            'svc.service': claim('service', 8, 4, 9)}
    assert ledger.victim(live, True, 1.15) == ('new.service', 'free memory below floor')
    assert ledger.victim(live, False, 1.15) == (None, None)


def test_floor_breach_never_stops_a_unit_too_small_to_relieve_it():
    live = {'trainer.service': dict(claim('experiment', 98, 97, 1), priority='high'),
            'collector.service': dict(claim('service', 0.3, 0.07, 9), priority='medium')}
    assert ledger.victim(live, True, 1.15) == (None, None)  # the sole real candidate is within budget x overshoot
    live['gen.service'] = dict(claim('collection', 4.5, 0.9, 5), priority='low')
    assert ledger.victim(live, True, 1.15)[0] == 'gen.service'


def test_outstanding_demand_is_unspent_budget(monkeypatch):
    monkeypatch.setattr(ledger, 'mem_available', lambda: 40 * GIB)
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: {'a.service': 2 * GIB, 'b.service': 12 * GIB}[unit])
    now = ledger.time.time()
    state = {'claims': {'a.service': claim('experiment', 10, 0, now), 'b.service': claim('experiment', 10, 0, now)},
             'events': []}
    free, live = ledger.headroom(state, {})
    assert free == 32 * GIB  # a still ramping counts 8 GiB more; b is past its budget and counts nothing
    assert live['b.service']['used'] == 12 * GIB


def test_claims_of_finished_units_are_released(monkeypatch):
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: None)
    state = {'claims': {'done.service': claim('experiment', 4, 0, 0)}, 'events': []}
    assert ledger.live_claims(state, {}) == {}
    assert state['claims'] == {} and state['events'][-1]['event'] == 'released'


def test_attached_container_is_charged_to_its_unit(monkeypatch, tmp_path):
    # A `docker start -a NAME` unit holds only the client; the container's cgroup and its CUDA processes count too.
    unit_cg, container_cg = tmp_path / 'unit', tmp_path / 'container'
    for path, current, procs in ((unit_cg, GIB, '10\n'), (container_cg, 6 * GIB, '20\n21\n')):
        path.mkdir()
        (path / 'memory.current').write_text(str(current))
        (path / 'cgroup.procs').write_text(procs)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active', str(unit_cg).removeprefix('/sys/fs/cgroup')))
    monkeypatch.setattr(ledger, 'unit_containers', lambda unit, command=None, extra=(), cgroup=None:
                        [ledger.container_name(command)] if ledger.container_name(command) else [])
    monkeypatch.setattr(ledger, 'container_cgroups', lambda names: [str(container_cg)] if names else [])
    real = ledger.cgroup_usage  # the unit's cgroup lives under /sys/fs/cgroup; point it at the fixture
    monkeypatch.setattr(ledger, 'cgroup_usage', lambda root, gpu: real(str(unit_cg) if root.endswith('/unit') else root, gpu))
    gpu = {21: 50 * GIB}
    assert ledger.unit_usage('t.service', gpu, ['docker', 'start', '-a', 'srv']) == GIB + 6 * GIB + 50 * GIB
    assert ledger.unit_usage('t.service', gpu, ['(adopted)']) == GIB


def test_a_running_claim_reserves_only_a_fraction_of_its_unspent_budget_after_ramp_up(monkeypatch):
    # Oversubscription: the teacher at 56 of its 62 GiB, a CPU job at 2 of 30, a young job still ramping.
    monkeypatch.setattr(ledger, 'mem_available', lambda: 30 * GIB)
    use = {'teacher.service': 56 * GIB, 'young.service': 2 * GIB, 'cpu.service': 2 * GIB}
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: use[unit])
    now = ledger.time.time()
    state = {'claims': {'teacher.service': dict(claim('service', 62, 0, now - 7200), gpu=True),
                        'cpu.service': claim('experiment', 30, 0, now - 7200),
                        'young.service': claim('experiment', 10, 0, now - 60)}, 'events': []}
    free, live = ledger.headroom(state, {})
    # gpu unit: half of 6 GiB; cpu unit: a quarter of 28 GiB; young: the whole 8 GiB
    assert free == 30 * GIB - 3 * GIB - 7 * GIB - 8 * GIB
    assert state['claims']['young.service']['peak'] == 2 * GIB


def test_one_cache_release_at_a_time(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    # Never the real balloon: it touches up to 24 GB of anonymous memory (a ledgered suite was OOM-killed by it).
    monkeypatch.setattr(ledger, 'balloon_reclaim', lambda *a, **k: 0)
    pidfile = tmp_path / 'ledger.json.release.pid'
    pidfile.write_text(ledger.json.dumps({'pid': ledger.os.getpid(), 'started': ledger.time.time()}))  # a live walk
    assert ledger.release_cache([str(tmp_path)]) == {'skipped': 'another cache release is running'}
    # a walk stuck past its time (D state on a slow disk) no longer blocks the next release
    pidfile.write_text(ledger.json.dumps({'pid': ledger.os.getpid(), 'started': ledger.time.time() - 3 * ledger.RELEASE_SECONDS}))
    assert ledger.release_cache([str(tmp_path)])['files'] == 0


def test_the_guard_runs_one_walk_at_a_time_backs_off_after_a_poor_one_and_skips_without_cache_to_drop(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'has_gb10', lambda: True)
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'cuda_free_bytes', lambda: None)
    monkeypatch.setattr(ledger, 'mem_free', lambda: 4 * GIB)
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'cuda_headroom', lambda *_: 0)
    reclaim = {'bytes': 5 * GIB}
    monkeypatch.setattr(ledger, 'reclaimable', lambda: reclaim['bytes'])
    monkeypatch.setattr(ledger, 'mem_available', lambda: 4 * GIB + reclaim['bytes'])
    clock = {'now': 1000.0}
    monkeypatch.setattr(ledger.time, 'time', lambda: clock['now'])
    started = []

    walks = []

    class Walk:
        def __init__(self, command, **_):
            started.append(command)
            walks.append(self)
            self.done = False
        def poll(self):
            return 0 if self.done else None
        def communicate(self):
            return '{"files": 3, "free_before_gb": 4.0, "free_after_gb": 4.2}', None
    monkeypatch.setattr(ledger.subprocess, 'Popen', Walk)
    ticks = {'n': 0}

    def sleep(_):
        clock['now'] += 120
        ticks['n'] += 1
        if ticks['n'] == 3:
            walks[0].done = True  # it freed 0.2 GiB: the next walk waits half an hour
        if ticks['n'] == 10:
            reclaim['bytes'] = GIB  # nothing left worth dropping
        if ticks['n'] == 30:
            raise StopIteration
    monkeypatch.setattr(ledger.time, 'sleep', sleep)
    args = type('Args', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 5, 'once': False})()
    try:
        ledger.guard(args)
    except StopIteration:
        pass
    # one walk while it ran; then a pause of 1800 s (15 ticks of 120 s); by then nothing was left worth dropping
    assert len(started) == 1 and started[0][-1] == 'release-cache'
    assert started[0][:2] == ['systemd-run', '--user']
    assert 'natlang-cache-reclaim' in started[0] and 'MemoryMax=26G' in started[0]
    assert f'RuntimeMaxSec={2 * ledger.RELEASE_SECONDS}' in started[0]


def test_the_guard_walks_again_after_a_pause_when_the_last_walk_freed_little(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'has_gb10', lambda: True)
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'cuda_free_bytes', lambda: None)
    monkeypatch.setattr(ledger, 'mem_free', lambda: 4 * GIB)
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'cuda_headroom', lambda *_: 0)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 5 * GIB)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 9 * GIB)
    clock = {'now': 1000.0}
    monkeypatch.setattr(ledger.time, 'time', lambda: clock['now'])
    started = []

    class Walk:
        def __init__(self, command, **_):
            started.append(clock['now'])
        def poll(self):
            return 0
        def communicate(self):
            return '{"free_before_gb": 4.0, "free_after_gb": 4.1}', None
    monkeypatch.setattr(ledger.subprocess, 'Popen', Walk)

    def sleep(_):
        clock['now'] += 300
        if clock['now'] > 1000 + 4000:
            raise StopIteration
    monkeypatch.setattr(ledger.time, 'sleep', sleep)
    args = type('Args', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 5, 'once': False})()
    try:
        ledger.guard(args)
    except StopIteration:
        pass
    assert [round(t - started[0]) for t in started] == [0, 2100]  # done at the next check, then 1800 s


@pytest.mark.parametrize('physical_gb,available_gb,expected', [
    (1, 58, [1000, 1062, 1124]),  # cached files block CUDA despite ample admission headroom
    (1, 9, [1000]),             # real memory pressure retains the poor-walk backoff
    (12, 58, [1000]),           # ordinary physical headroom retains the poor-walk backoff
])
def test_guard_retries_cache_reclaim_for_cuda_without_overlapping_or_spinning(
        monkeypatch, tmp_path, physical_gb, available_gb, expected):
    monkeypatch.setattr(ledger, 'has_gb10', lambda: True)
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'CHECKPOINT_WRITES', str(tmp_path / 'no-writes'))
    monkeypatch.setattr(ledger, 'mem_free', lambda: physical_gb * GIB)
    monkeypatch.setattr(ledger, 'mem_available', lambda: available_gb * GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: (available_gb - physical_gb) * GIB)
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'cuda_free_bytes', lambda: None)
    clock = {'now': 1000}
    monkeypatch.setattr(ledger.time, 'time', lambda: clock['now'])
    started = []

    class Walk:
        def __init__(self, *_args, **_kwargs):
            self.at = clock['now']
            started.append(self.at)
        def poll(self):
            return 0 if clock['now'] >= self.at + 2 else None
        def communicate(self):
            return '{"free_before_gb":1,"free_after_gb":1.1}', None

    monkeypatch.setattr(ledger.subprocess, 'Popen', Walk)
    def sleep(_):
        clock['now'] += 2
        if clock['now'] > 1130:
            raise StopIteration
    monkeypatch.setattr(ledger.time, 'sleep', sleep)
    args = type('Args', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 2, 'once': False})()
    with pytest.raises(StopIteration):
        ledger.guard(args)
    assert started == expected


def test_a_held_budget_counts_in_full_however_long_the_job_has_run(monkeypatch):
    # The warm-up grows to more sequence passes on its own schedule and checks MemFree before each update.
    monkeypatch.setattr(ledger, 'mem_available', lambda: 30 * GIB)
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: 38 * GIB)
    now = ledger.time.time()
    state = {'claims': {'warmup.service': dict(claim('experiment', 42, 0, now - 7200), peak=38 * GIB,
                                               peak_since=now - 7200, hold_budget=True)}, 'events': []}
    free, _ = ledger.headroom(state, {})
    assert free == 26 * GIB


def test_re_adoption_keeps_the_admission_time_and_peak_and_can_hold_the_budget(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    procs = tmp_path / 'cg'
    procs.mkdir()
    (procs / 'cgroup.procs').write_text('')
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active', '/../../..' + str(procs)))
    with ledger.ledger() as state:
        state['claims']['warmup.service'] = dict(claim('experiment', 40, 0, 123.0), command=['docker', 'start', '-a', 'w'],
                                                 peak=38 * GIB, peak_since=200.0)
    args = type('Args', (), {'unit': 'warmup', 'budget_gb': 42, 'cls': 'experiment', 'hold_budget': True, 'priority': None})()
    ledger.adopt(args)
    with ledger.ledger() as state:
        held = state['claims']['warmup.service']
    assert (held['admitted'], held['budget'], held['peak'], held['peak_since'], held['hold_budget'], held['command']) == \
        (123.0, 42 * GIB, 38 * GIB, 200.0, True, ['docker', 'start', '-a', 'w'])


def test_re_adoption_preserves_the_exact_managed_restart_and_requeues_with_new_claim(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    procs = tmp_path / 'cg'
    procs.mkdir()
    (procs / 'cgroup.procs').write_text('')
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active', '/../../..' + str(procs)))
    spec = {'unit': 'render.service', 'budget': 16 * GIB, 'cls': 'experiment', 'priority': 'low',
            'command': ['docker', 'start', '-a', 'render'], 'resumable': True,
            'workdir': '/exact/checkout', 'env': ['PIN=exact'], 'containers': ['render'],
            'cuda_budget': 2 * GIB, 'host_max_gb': 16, 'stop_seconds': 90,
            'reserve': 4 * GIB, 'reserve_explicit': True}
    with ledger.ledger() as state:
        state['claims']['render.service'] = ledger.claim_for(spec, now=123.0)
    args = type('Args', (), {'unit': 'render', 'budget_gb': 24, 'cls': 'experiment',
                            'hold_budget': False, 'priority': None})()
    ledger.adopt(args)
    with ledger.ledger() as state:
        held = state['claims']['render.service']
        assert ledger.resumable(held)
        assert held['cuda_budget'] == 2 * GIB and held['stop_seconds'] == 90
        assert held['host_max'] == 16 and held['priority'] == 'low'
        assert ledger.requeue_spec(state, 'render.service', now=200)
        queued = state['waiting']['render.service']
        assert queued['budget'] == 24 * GIB
        assert queued['spec'] == {**spec, 'budget': 24 * GIB, 'hold_budget': False}
        assert spec['budget'] == 16 * GIB


@pytest.mark.parametrize('fixed_key', ['hold_budget', 'fixed_claim'])
def test_re_adoption_releases_fixed_reservation_only_explicitly(monkeypatch, tmp_path, fixed_key):
    from types import SimpleNamespace
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    procs = tmp_path / 'cg'
    procs.mkdir()
    (procs / 'cgroup.procs').write_text('')
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active', '/../../..' + str(procs)))
    spec = {'unit': 'teacher.service', 'budget': 13 * GIB, 'cls': 'experiment', 'priority': 'medium',
            'command': ['teacher'], 'resumable': False, 'workdir': '/exact/pin', 'env': ['PIN=exact'],
            'containers': [], 'host_max_gb': 13, 'reserve': 7.5 * GIB, 'reserve_explicit': True,
            'hold_budget': True}
    with ledger.ledger() as state:
        state['claims']['teacher.service'] = ledger.claim_for(spec, now=123.0)
        state['claims']['teacher.service'].pop('hold_budget')
        state['claims']['teacher.service'][fixed_key] = True
    args = SimpleNamespace(unit='teacher', budget_gb=13, cls='experiment', hold_budget=False, priority=None)
    ledger.adopt(args)
    with ledger.ledger() as state:
        assert ledger.fixed_claim(state['claims']['teacher.service'])
    args.release_fixed_claim = True
    ledger.adopt(args)
    with ledger.ledger() as state:
        current = state['claims']['teacher.service']
        assert not ledger.fixed_claim(current)
        assert current['host_max'] == 13 and current['budget'] == 13 * GIB
        assert current['admitted'] == 123.0 and not current['resumable']
        assert current['spec'] == {**spec, 'hold_budget': False}
        assert state['events'][-1]['fixed_claim_released'] is True


def test_container_names_come_from_attached_and_named_runs():
    assert ledger.container_name(['docker', 'start', '-a', 'natlang-x']) == 'natlang-x'
    assert ledger.container_name('/usr/bin/docker run --rm --name pi-executor --gpus all img') == 'pi-executor'
    assert ledger.container_name(['python3', 'train.py']) is None


@pytest.mark.parametrize('all_processes', [False, True])
def test_graceful_termination_keeps_checkpoint_dependencies_alive(monkeypatch, all_processes):
    calls = []
    monkeypatch.setattr(ledger.subprocess, 'run', lambda argv, **kwargs: calls.append(argv))
    monkeypatch.setattr(ledger.subprocess, 'Popen', lambda argv, **kwargs: calls.append(argv))
    ledger.terminate('learner.service', ['actor'], all_processes=all_processes)
    assert calls == [
        ['docker', 'kill', '--signal', 'SIGTERM', 'actor'],
        ['systemctl', '--user', 'kill', '--signal=SIGTERM',
         '--kill-whom=all' if all_processes else '--kill-whom=main', 'learner.service'],
    ]
    calls.clear()
    ledger.kill('learner.service', ['actor'])
    assert calls == [
        ['docker', 'kill', 'actor'],
        ['systemctl', '--user', 'kill', '--signal=SIGKILL', '--kill-whom=all', 'learner.service'],
        ['systemctl', '--user', 'stop', 'learner.service'],
    ]


def test_cgroup_usage_leaves_out_reclaimable_page_cache_but_keeps_shared_memory(tmp_path):
    (tmp_path / 'memory.current').write_text(str(30 * GIB))
    (tmp_path / 'cgroup.procs').write_text('7\n')
    (tmp_path / 'memory.stat').write_text(f'anon {18 * GIB}\nfile {12 * GIB}\nshmem {2 * GIB}\n')
    assert ledger.cgroup_usage(str(tmp_path), {7: 5 * GIB}) == 30 * GIB - 10 * GIB + 5 * GIB


def test_cgroup_usage_leaves_out_lazily_freed_anonymous_memory(tmp_path, monkeypatch):
    cg = tmp_path / 'cg'
    cg.mkdir()
    (cg / 'memory.current').write_text(str(30 * GIB))
    (cg / 'cgroup.procs').write_text('7\n8\n')
    (cg / 'memory.stat').write_text(f'anon {28 * GIB}\nfile {2 * GIB}\nshmem 0\n')
    proc = tmp_path / 'proc'
    (proc / '7').mkdir(parents=True)
    (proc / '7' / 'smaps_rollup').write_text(f'Rss: {27 * GIB // 1024} kB\nLazyFree: {22 * GIB // 1024} kB\n')
    monkeypatch.setattr(ledger, 'PROC', str(proc))  # pid 8 has no readable smaps: counts nothing freed
    assert ledger.cgroup_usage(str(cg), {7: 50 * GIB}) == 30 * GIB - 2 * GIB - 22 * GIB + 50 * GIB


def test_a_guard_stop_waits_out_the_victims_grace_and_kills_only_in_an_emergency():
    pending = {'deadline': 1000.0, 'container': 'c'}
    emergency = 3 * GIB
    assert ledger.escalation(pending, 500.0, 20 * GIB, emergency, active=True) == 'wait'  # writing its checkpoint
    assert ledger.escalation(pending, 500.0, 5 * GIB, emergency, active=True) == 'wait'  # below the floor, not yet critical
    assert ledger.escalation(pending, 500.0, 2 * GIB, emergency, active=True) == 'kill'  # emergency: no grace
    assert ledger.escalation(pending, 1000.0, 20 * GIB, emergency, active=True) == 'kill'  # grace over
    assert ledger.escalation(pending, 500.0, 2 * GIB, emergency, active=False) == 'done'  # it exited


def test_killed_pending_stop_does_not_block_the_next_preemption():
    assert ledger.graceful_stop_pending({'checkpointing.service': {'deadline': 1000.0}})
    assert not ledger.graceful_stop_pending({'killed.service': {'deadline': 1000.0, 'killed': True}})
    assert ledger.graceful_stop_pending({
        'killed.service': {'deadline': 1000.0, 'killed': True},
        'checkpointing.service': {'deadline': 1000.0},
    })


def test_the_guard_signals_one_victim_then_watches_it_without_stopping_another(monkeypatch, tmp_path):
    import json
    import types
    state = {'claims': {'big.service': {'budget': 8 * GIB, 'class': 'experiment', 'admitted': 1, 'command': [],
                                        'stop_seconds': 600, 'stop_seconds_explicit': True},
                        'other.service': {'budget': 8 * GIB, 'class': 'experiment', 'admitted': 2, 'command': []}},
             'events': []}
    path = tmp_path / 'ledger.json'
    path.write_text(json.dumps(state))
    monkeypatch.setattr(ledger, 'STATE', str(path))
    calls = []
    monkeypatch.setattr(ledger, 'checkpoint_writes', lambda path=None, limit=2000: [])
    # Docker subprocess timeout polling also calls time.sleep; keep this test's
    # simulated guard iterations independent of host containers and subprocesses.
    monkeypatch.setattr(ledger, 'unit_containers', lambda *args, **kwargs: ())
    monkeypatch.setattr(ledger, 'terminate', lambda unit, container: calls.append(('term', unit)))
    monkeypatch.setattr(ledger, 'kill', lambda unit, container: calls.append(('kill', unit)))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 0)
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    live = {'big.service': {'class': 'experiment', 'budget': 8 * GIB, 'used': 4 * GIB, 'admitted': 1},
            'other.service': {'class': 'experiment', 'budget': 8 * GIB, 'used': 4 * GIB, 'admitted': 2}}
    monkeypatch.setattr(ledger, 'live_claims', lambda state, gpu, usage=None: dict(live))
    available = [5 * GIB]
    monkeypatch.setattr(ledger, 'mem_available', lambda: available[0])
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active', ''))
    passes = []

    def sleep(_seconds):
        passes.append(list(calls))
        if len(passes) == 1:
            available[0] = 5 * GIB  # still below the floor: the victim keeps its grace, no second victim
        elif len(passes) == 2:
            available[0] = 2 * GIB  # below the emergency level: kill it now
        else:
            raise StopIteration
    monkeypatch.setattr(ledger.time, 'sleep', sleep)
    args = types.SimpleNamespace(floor_gb=8, overshoot=1.15, interval=5, once=False, emergency_gb=3)
    try:
        ledger.guard(args)
    except StopIteration:
        pass
    assert passes[0] == [('term', 'other.service')]  # below the floor: the newest gets SIGTERM, not a kill
    assert passes[1] == [('term', 'other.service')]  # checkpointing within its grace: nothing new
    assert passes[2] == [('term', 'other.service'), ('kill', 'other.service')]
    events = json.loads(path.read_text())['events']
    assert [e['event'] for e in events if not e['event'].startswith('stopped without')] == ['stopped', 'killed after grace'] and events[-1]['reason'] == 'emergency'


def test_stop_grace_scales_with_the_familys_measured_checkpoint():
    writes = [{'unit': 'natlang-mellum-qat-foundation-113800.service', 'bytes': 46_800_000_000, 'seconds': 250.0},
              {'unit': 'natlang-lfm-warmup-0900', 'bytes': 1_400_000_000, 'seconds': 7.0},
              {'unit': 'natlang-lfm-warmup-0901', 'bytes': 100 << 20, 'seconds': 5.0}]  # small: latency, not rate
    sizes = ledger.family_state_bytes(writes)
    assert sizes == {'natlang-mellum-qat-foundation': 46_800_000_000, 'natlang-lfm-warmup': 1_400_000_000}
    throughput = ledger.write_throughput(writes)
    assert throughput == 200e6  # the median of the large writes (187 and 200 MB/s)
    mellum = ledger.grace_seconds('natlang-mellum-qat-foundation-150000.service', {}, sizes, throughput)
    lfm = ledger.grace_seconds('natlang-lfm-warmup-1200.service', {}, sizes, throughput)
    probe = ledger.grace_seconds('pytest-quant-1200.service', {}, sizes, throughput)
    assert 450 < mellum < 500 and 20 < lfm < 40 and probe == ledger.GRACE_MIN
    explicit = {'stop_seconds': 600, 'stop_seconds_explicit': True}
    assert ledger.grace_seconds('natlang-lfm-warmup-1200.service', explicit, sizes, throughput) == 600
    # Containerized trainers can write checkpoint telemetry under HOME=/tmp, invisible to the host ledger.
    # They still need enough time for an emergency optimizer-state checkpoint on memory-pressure stops.
    high_unmeasured = {'class': 'experiment', 'priority': 'high'}
    low_unmeasured = {'class': 'experiment', 'priority': 'low'}
    assert ledger.grace_seconds('natlang-new-trainer.service', high_unmeasured, sizes, throughput) == 90
    assert ledger.grace_seconds('natlang-new-trainer.service', low_unmeasured, sizes, throughput) == ledger.GRACE_MIN
    assert ledger.write_throughput([]) == ledger.DEFAULT_THROUGHPUT


def test_under_the_floor_the_cheapest_stop_per_grace_goes_first_within_a_class():
    live = {'trainer.service': claim('experiment', 60, 50, 1), 'probe.service': claim('experiment', 8, 6, 2),
            'svc.service': claim('service', 40, 30, 3)}
    grace = {'trainer.service': 480, 'probe.service': 5, 'svc.service': 5}
    # the probe frees 6 GB in ~5 s; the trainer 50 GB over 8 min; the service class is protected regardless
    assert ledger.victim(live, True, 1.15, grace=grace) == ('probe.service', 'free memory below floor')
    del live['probe.service']
    assert ledger.victim(live, True, 1.15, grace=grace)[0] == 'trainer.service'


def running(cls, budget, used, priority=None, age=3600, **extra):
    c = claim(cls, budget, used, ledger.time.time() - age)
    c.update(priority=priority, spec={'reserve': 8 * GIB, 'budget': budget * GIB}, **extra)
    return c


def test_admission_is_by_real_headroom_so_claims_may_exceed_the_machine(monkeypatch):
    # 87 GiB claimed, 5 used: the old claim-sum rule refused a 40 GiB GPU job on a 121 GiB machine
    monkeypatch.setattr(ledger, 'mem_available', lambda: 110 * GIB)
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: 5 * GIB)
    now = ledger.time.time()
    state = {'claims': {'cpu.service': claim('experiment', 87, 0, now - 3600)}, 'events': []}
    free, _ = ledger.headroom(state, {})
    assert free == 110 * GIB - int(0.25 * 82 * GIB)
    assert ledger.fits(free, 40 * GIB, 8 * GIB)
    state['claims']['cpu.service']['fixed_claim'] = True  # opt-out: the whole unspent budget reserved
    assert ledger.headroom(state, {})[0] == 110 * GIB - 82 * GIB
    assert not ledger.fits(110 * GIB - 82 * GIB, 40 * GIB, 8 * GIB)


def test_gpu_units_reserve_more_of_their_unclaimed_remainder_than_cpu_units():
    gpu, cpu = running('experiment', 40, 10, gpu=True), running('experiment', 40, 10)
    assert ledger.outstanding(gpu) == 15 * GIB and ledger.outstanding(cpu) == int(7.5 * GIB)
    assert ledger.outstanding(running('experiment', 40, 10, age=60)) == 30 * GIB  # still ramping up


def test_priorities_default_by_class_and_can_be_declared():
    assert ledger.priority_of(claim('experiment', 1, 0, 0)) == 2 and ledger.priority_of(claim('service', 1, 0, 0)) == 3
    assert ledger.priority_of(running('experiment', 1, 0, priority='high')) == 3
    assert ledger.priority_of(running('collection', 1, 0, priority='low')) == 1
    assert ledger.PRIORITY_OOM['high'] < ledger.PRIORITY_OOM['medium'] < ledger.PRIORITY_OOM['low']


def test_the_waiting_queue_is_ordered_by_priority_then_arrival_and_drops_abandoned_waiters():
    now = 1000.0
    state = {'waiting': {'low.service': {'priority': 'low', 'since': 1, 'seen': now},
                         'high-late.service': {'priority': 'high', 'since': 5, 'seen': now},
                         'high-early.service': {'priority': 'high', 'since': 2, 'seen': now},
                         'gone.service': {'priority': 'high', 'since': 0, 'seen': now - 500},
                         'requeued.service': {'priority': 'medium', 'since': 3, 'requeued': True}}}
    assert [u for u, _ in ledger.waiting_order(state, now)] == \
        ['high-early.service', 'high-late.service', 'requeued.service', 'low.service']


def test_preemption_picks_the_lowest_priority_resumable_units_and_never_equals_or_services():
    live = {'train.service': running('experiment', 40, 38, priority='high'),
            'eval.service': running('experiment', 20, 18, priority='medium'),
            'render-a.service': running('collection', 20, 15, priority='low'),
            'render-b.service': running('collection', 20, 6, priority='low'),
            'teacher.service': dict(running('service', 62, 56), resumable=False)}
    wanted = {'priority': 'high', 'budget': 30 * GIB, 'reserve': 8 * GIB}
    plan = ledger.preemption_plan(live, 14 * GIB, wanted)
    assert plan == ['render-a.service', 'render-b.service']  # lowest priority first, biggest first; teacher/train untouched
    assert ledger.preemption_plan(live, 60 * GIB, wanted) == []  # fits already
    assert ledger.preemption_plan(live, 10 * GIB, dict(wanted, budget=120 * GIB)) == []  # cannot fit even so: no needless stops
    assert ledger.preemption_plan(live, 10 * GIB, dict(wanted, priority='low')) == []  # nothing lower than low
    assert 'eval.service' not in ledger.preemption_plan(live, 10 * GIB, dict(wanted, priority='medium'))


def test_pressure_stops_the_lowest_priority_first_unless_a_higher_one_is_over_its_budget():
    live = {'train.service': running('experiment', 40, 30, priority='high', age=9000),
            'render.service': running('collection', 20, 10, priority='low', age=10)}
    assert ledger.victim(live, True, 1.15)[0] == 'render.service'  # even though it is older/cheaper class order says otherwise
    live['train.service']['used'] = 50 * GIB  # above its own claimed budget x overshoot
    assert ledger.victim(live, True, 1.15)[0] == 'train.service'
    live['train.service']['used'] = 40 * GIB  # at its budget: never killed for using what it claimed
    assert ledger.victim(live, True, 1.15)[0] == 'render.service'


def test_a_stopped_resumable_unit_is_requeued_with_its_spec_and_a_service_is_not():
    state = {'claims': {'render.service': running('collection', 20, 10, priority='low'),
                        'teacher.service': running('service', 62, 56)}, 'events': []}
    assert ledger.requeue_spec(state, 'render.service', now=100.0)
    entry = state['waiting']['render.service']
    assert entry['requeued'] and entry['priority'] == 'low' and entry['not_before'] > 100 and entry['spec']
    state['claims']['teacher.service']['resumable'] = False
    assert not ledger.requeue_spec(state, 'teacher.service') and 'teacher.service' not in state['waiting']
    assert not ledger.requeue_spec({'claims': {'old.service': claim('experiment', 1, 0, 0)}, 'events': []}, 'old.service')  # legacy claim: no spec


def test_a_unit_stopped_again_soon_after_its_relaunch_backs_off_and_a_settled_one_starts_over():
    state = {'claims': {'render.service': running('collection', 20, 10, priority='low')}, 'events': []}
    state['claims']['render.service'].update(admitted=1000.0, requeue_delay=ledger.REQUEUE_DELAY)
    assert ledger.requeue_spec(state, 'render.service', now=1100.0)
    assert state['waiting']['render.service']['not_before'] == 1100 + 2 * ledger.REQUEUE_DELAY
    state['claims']['render.service'].update(requeue_delay=ledger.REQUEUE_DELAY_MAX)
    ledger.requeue_spec(state, 'render.service', now=1100.0)
    assert state['waiting']['render.service']['delay'] == ledger.REQUEUE_DELAY_MAX
    later = 1000.0 + ledger.REQUEUE_SETTLED + 1
    ledger.requeue_spec(state, 'render.service', now=later)
    assert state['waiting']['render.service']['not_before'] == later + ledger.REQUEUE_DELAY


def test_the_guard_preempts_for_the_queue_head_then_relaunches_when_room_returns(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'CHECKPOINT_WRITES', str(tmp_path / 'none'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    available = [30 * GIB]
    monkeypatch.setattr(ledger, 'mem_available', lambda: available[0])
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: 30 * GIB)
    calls, launched = [], []
    monkeypatch.setattr(ledger, 'terminate', lambda unit, container: calls.append(unit))
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('inactive', ''))
    monkeypatch.setattr(ledger, 'forget_failure', lambda unit: None)
    monkeypatch.setattr(ledger, 'time', type('T', (), {'time': staticmethod(lambda: now[0]), 'sleep': staticmethod(lambda s: None)}))
    now = [10000.0]
    with ledger.ledger() as state:
        state['claims']['render.service'] = running('collection', 40, 30, priority='low', admitted=1.0) \
            if False else dict(running('collection', 40, 30, priority='low'), admitted=1.0)
        state['waiting'] = {'train.service': {'priority': 'high', 'since': 9990.0, 'seen': 10000.0, 'budget': 40 * GIB,
                                              'reserve': 8 * GIB}}
    args = type('A', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 0, 'once': True})()
    ledger.guard(args)
    assert calls == ['render.service']  # the high job cannot fit by real headroom: the low resumable unit is stopped
    with ledger.ledger() as state:
        assert state['waiting']['render.service']['requeued']  # and requeued for later


def test_the_guard_relaunches_a_requeued_unit_once_its_delay_has_passed_and_it_fits(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'CHECKPOINT_WRITES', str(tmp_path / 'none'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 90 * GIB)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('inactive', ''))
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    now = ledger.time.time()
    spec = {'unit': 'render.service', 'budget': 20 * GIB, 'cls': 'collection', 'command': ['x'], 'priority': 'low',
            'resumable': True, 'reserve': 8 * GIB}
    with ledger.ledger() as state:
        state['waiting'] = {'render.service': {'priority': 'low', 'since': now, 'requeued': True, 'not_before': now + 3600,
                                               'budget': 20 * GIB, 'reserve': 8 * GIB, 'spec': spec}}
    args = type('A', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 0, 'once': True})()
    ledger.guard(args)
    assert launched == []  # delay not over
    with ledger.ledger() as state:
        state['waiting']['render.service']['not_before'] = now - 1
    ledger.guard(args)
    assert launched == ['render.service']
    with ledger.ledger() as state:
        assert 'render.service' in state['claims'] and not state['waiting']


def test_a_unit_declared_resumable_without_a_spec_is_preemptible_but_logged_not_requeued():
    c = dict(claim('experiment', 10, 5, 0), resumable=True)
    assert ledger.resumable(c)
    state = {'claims': {'u.service': c}, 'events': []}
    assert not ledger.requeue_spec(state, 'u.service', now=5.0)
    assert 'waiting' not in state or 'u.service' not in state['waiting']
    assert 'owner must restart' in state['events'][-1]['event']
    assert ledger.resumable(claim('experiment', 10, 5, 0))  # undeclared: rerunnable by default
    assert not ledger.resumable(dict(claim('experiment', 10, 5, 0), adopted=True))  # adopted: protected
    assert not ledger.resumable(claim('service', 10, 5, 0))
    assert ledger.preemption_plan({'u.service': c}, 0, {'priority': 'high', 'budget': 5 * GIB, 'reserve': 0}) == ['u.service']


def test_a_learned_budget_never_exceeds_what_the_machine_can_ever_admit(monkeypatch):
    monkeypatch.setattr(ledger, 'mem_total', lambda: 121 * GIB)
    state = {'family_peaks': {'natlang-e2e': 103 * GIB}}
    assert ledger.learned_budget(state, 'natlang-e2e-7777.service', 96 * GIB) == 105 * GIB


def test_a_waiting_run_does_not_start_cache_reclamation(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 1 * GIB)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 50 * GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 40 * GIB)
    monkeypatch.setattr(ledger, 'has_gb10', lambda: True)
    releases = []
    monkeypatch.setattr(ledger, 'start_release', lambda: releases.append('started'))
    args = type('A', (), {'cuda_budget_gb': None, 'budget_gb': 96, 'reserve_gb': 8, 'unit': 'e2e', 'priority': 'high', 'cls': 'experiment', 'wait': 0,
                          'host_max_gb': None, 'workdir': '.', 'env': [], 'stop_seconds': None, 'command': ['x'],
                          'resumable': None, 'hold_budget': False, 'oom_policy': 'stop', 'cuda_budget_gb': None})()
    seen = []
    def peek(_):
        with ledger.ledger() as state:
            seen.append(list(state.get('waiting', {})))
        raise KeyboardInterrupt
    monkeypatch.setattr(ledger.time, 'sleep', peek)
    args.wait = 100
    with pytest.raises(KeyboardInterrupt):
        ledger.run(args)
    assert seen == [['e2e.service']]
    assert releases == []


@pytest.mark.parametrize('arch,gpu,expected', [
    ('x86_64', 'NVIDIA GeForce RTX 4060', False),
    ('aarch64', 'NVIDIA GB10\n', True),
    ('aarch64', 'NVIDIA A100\n', False),
])
def test_cache_reclamation_hardware_detection(monkeypatch, arch, gpu, expected):
    from types import SimpleNamespace
    monkeypatch.setattr(ledger.os, 'uname', lambda: SimpleNamespace(machine=arch))
    queried = []
    monkeypatch.setattr(ledger.subprocess, 'run',
                        lambda argv, **_: queried.append(argv) or SimpleNamespace(stdout=gpu))
    assert REAL_HAS_GB10() is expected
    assert bool(queried) is (arch == 'aarch64')


@pytest.mark.parametrize('gb10,priority,override,expected', [
    (False, 'high', None, False),
    (True, 'medium', None, False),
    (True, 'high', None, True),
    (True, 'high', False, False),
    (True, 'medium', True, True),
])
def test_admitted_run_reclaims_cache_only_for_gb10_cuda(
        monkeypatch, tmp_path, gb10, priority, override, expected):
    from types import SimpleNamespace
    guard_env(monkeypatch, tmp_path, [30 * GIB], {})
    monkeypatch.setattr(ledger, 'has_gb10', lambda: gb10)
    monkeypatch.setattr(ledger, 'mem_free', lambda: GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 25 * GIB)
    calls = []
    monkeypatch.setattr(ledger, 'start_release', lambda: calls.append('release'))
    monkeypatch.setattr(ledger, 'launch', lambda spec: calls.append(spec['unit']) or 0)
    ledger.run(SimpleNamespace(
        unit='probe', budget_gb=3, reserve_gb=2, cuda_budget_gb=None, cuda_cache_reclaim=override,
        priority=priority, cls='experiment', wait=0, resumable=False, host_max_gb=3,
        oom_policy='stop', workdir='.', env=[], stop_seconds=None, command=['probe'], hold_budget=False,
        container=[],
    ))
    assert calls == (['release', 'probe.service'] if expected else ['probe.service'])


def test_discrete_guard_does_not_start_cache_reclamation(monkeypatch, tmp_path):
    from types import SimpleNamespace
    guard_env(monkeypatch, tmp_path, [12 * GIB], {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 10 * GIB)
    releases = []
    monkeypatch.setattr(ledger, 'start_release', lambda: releases.append('started'))
    ledger.guard(SimpleNamespace(floor_gb=8, overshoot=1.15, interval=5, once=True))
    assert releases == []


def test_blockers_name_the_non_preemptible_units_in_status_and_refusals():
    live = {'tests.service': running('experiment', 40, 32, priority='medium', resumable=False),
            'train.service': running('experiment', 40, 30, priority='high'),
            'render.service': running('collection', 20, 10, priority='low')}
    rows = ledger.non_preemptible(live, {'priority': 'high'})
    assert [(r['unit'], r['reason']) for r in rows] == [('tests.service', 'not resumable'),
                                                       ('train.service', 'priority high is not below high')]
    assert 'tests.service' in ledger.blocked_by(live, {'priority': 'high'}) and 'render.service' not in ledger.blocked_by(live, {'priority': 'high'})


def test_a_undeclared_test_unit_is_preempted_for_high_priority_work():
    live = {'tests.service': dict(claim('experiment', 40, 32, 1), priority='medium')}
    assert ledger.preemption_plan(live, 20 * GIB, {'priority': 'high', 'budget': 40 * GIB, 'reserve': 8 * GIB}) == ['tests.service']


def test_unit_containers_find_detached_runs_from_the_command_line_of_the_client(monkeypatch, tmp_path):
    cg = tmp_path / 'cg'
    cg.mkdir()
    (cg / 'cgroup.procs').write_text('4242\n')
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active', '/../../..' + str(cg)))
    proc = tmp_path / 'proc' / '4242'
    proc.mkdir(parents=True)
    (proc / 'cmdline').write_bytes(b'docker\0run\0--rm\0--name\0render-b00\0img\0')
    real_open = open
    monkeypatch.setattr('builtins.open', lambda path, *a, **k: real_open(str(path).replace('/proc/4242', str(proc)), *a, **k))
    assert ledger.unit_containers('static-render-b00-57085.service', ['env', 'x.sh'], ['extra']) == \
        ['extra', 'static-render-b00-57085', 'render-b00']


def test_stop_containers_stops_only_running_ones_and_a_requeue_waits_for_them(monkeypatch):
    stopped = []
    monkeypatch.setattr(ledger, 'container_running', lambda name: name == 'render-b00')
    monkeypatch.setattr(ledger.subprocess, 'Popen', lambda cmd, **k: stopped.append(cmd))
    ledger.stop_containers(['render-b00', 'gone'])
    assert stopped == [['docker', 'stop', '-t', '10', 'render-b00']]


def test_launch_puts_local_bin_first_on_path(monkeypatch):
    seen = []
    monkeypatch.setattr(ledger.subprocess, 'run', lambda cmd, **k: seen.append(cmd) or type('R', (), {'returncode': 0})())
    spec = {'unit': 'u.service', 'budget': GIB, 'priority': 'low', 'oom_policy': 'stop', 'workdir': '.', 'env': [],
            'command': ['node', '-v'], 'stop_seconds': 5, 'containers': ['c1']}
    ledger.launch(spec)
    cmd = seen[-1]
    assert any(a.startswith('PATH=') and a[5:].startswith(ledger.os.path.expanduser('~/.local/bin') + ':') for a in cmd)
    assert 'docker stop -t 5 u c1' in ' '.join(cmd)


def test_launch_preserves_shell_local_expansion_for_the_actual_child(monkeypatch):
    seen = []
    monkeypatch.setattr(ledger.subprocess, 'run', lambda cmd, **k: seen.append(cmd) or type('R', (), {'returncode': 0})())
    script = 'only_in_shell=preserved; printf "%s" "${only_in_shell}"'
    spec = {'unit': 'u.service', 'budget': GIB, 'priority': 'low', 'oom_policy': 'stop',
            'workdir': '.', 'env': [], 'command': ['bash', '-c', script], 'stop_seconds': 5}
    ledger.launch(spec)
    assert '--expand-environment=no' in seen[-1]
    assert seen[-1][-1] == script


def test_relative_executable_uses_admitted_workdir_and_preserves_resume_spec(monkeypatch, tmp_path):
    seen = []
    monkeypatch.setattr(ledger.subprocess, 'run', lambda cmd, **k: seen.append(cmd) or type('R', (), {'returncode': 0})())
    caller = tmp_path/'main'; checkout = tmp_path/'worktree'
    caller.mkdir(); checkout.mkdir(); monkeypatch.chdir(caller)
    spec = {'unit': 'u.service', 'budget': GIB, 'priority': 'low', 'oom_policy': 'stop',
            'workdir': str(checkout), 'env': [], 'command': ['scripts/check-main.sh', '--quick'],
            'stop_seconds': 5}
    ledger.launch(spec)
    assert seen[-1][-2:] == [str(checkout/'scripts/check-main.sh'), '--quick']
    assert seen[-1][seen[-1].index('--working-directory')+1] == str(checkout)
    assert spec['command'] == ['scripts/check-main.sh', '--quick']
    command = ['/exact/tool', 'relative-argument']
    ledger.launch({**spec, 'command': command})
    assert seen[-1][-len(command):] == command


def test_bare_executable_uses_admitted_path_instead_of_systemd_manager_path(monkeypatch, tmp_path):
    seen = []
    monkeypatch.setattr(ledger.subprocess, 'run', lambda cmd, **k: seen.append(cmd) or type('R', (), {'returncode': 0})())
    tools = tmp_path / 'tools'; tools.mkdir()
    node = tools / 'node'; node.write_text('#!/bin/sh\nexit 0\n'); node.chmod(0o755)
    spec = {'unit': 'u.service', 'budget': GIB, 'priority': 'low', 'oom_policy': 'stop',
            'workdir': str(tmp_path), 'env': [f'PATH={tools}'], 'command': ['node', '-v'], 'stop_seconds': 5}
    ledger.launch(spec)
    assert seen[-1][-2:] == [str(node), '-v']
    assert spec['command'] == ['node', '-v']


def test_a_cache_walk_stops_itself_at_its_deadline_and_skips_the_slow_disk_by_default(tmp_path, monkeypatch):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'balloon_reclaim', lambda *a, **k: 0)
    assert not any(root.startswith('/mnt/' + 'external') for root in ledger.CACHE_ROOTS)
    for i in range(3):
        (tmp_path / f'f{i}').write_bytes(b'x' * (17 << 20))
    assert ledger.release_cache([str(tmp_path)], seconds=-1)['files'] == 0  # deadline passed: no work at all
    assert ledger.release_cache([str(tmp_path)])['files'] == 3
    assert not (tmp_path / 'ledger.json.release.pid').exists()


def test_a_small_resumable_unit_backfills_behind_a_big_waiting_head_but_a_non_resumable_does_not():
    order = [('head.service', {}), ('small.service', {})]
    assert ledger.may_start(order, 'head.service', False, True)
    assert not ledger.may_start(order, 'head.service', False, False)
    assert ledger.may_start(order, 'small.service', True, True)
    assert not ledger.may_start(order, 'small.service', False, True)
    assert not ledger.may_start(order, 'small.service', True, False)


def test_the_guard_relaunches_a_requeued_unit_behind_a_head_that_waits_for_room(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'CHECKPOINT_WRITES', str(tmp_path / 'none'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 30 * GIB)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('inactive', ''))
    monkeypatch.setattr(ledger, 'container_running', lambda n: False)
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    now = ledger.time.time()
    spec = {'unit': 'small.service', 'budget': 1 * GIB, 'cls': 'experiment', 'command': ['x'], 'priority': 'medium',
            'resumable': True, 'reserve': 8 * GIB}
    with ledger.ledger() as state:  # no running claims to preempt; the head needs 75 GiB, 30 are free
        state['waiting'] = {'big.service': {'priority': 'high', 'since': now, 'seen': now, 'budget': 75 * GIB, 'reserve': 8 * GIB},
                            'small.service': {'priority': 'medium', 'since': now, 'requeued': True, 'not_before': now - 1,
                                              'budget': 1 * GIB, 'reserve': 8 * GIB, 'spec': spec}}
    ledger.guard(type('A', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 0, 'once': True})())
    assert launched == ['small.service']


def test_cancel_drops_a_queue_entry_and_reset_peak_clears_or_sets_a_family_peak(monkeypatch, tmp_path):
    from types import SimpleNamespace
    monkeypatch.setattr(ledger.subprocess, 'run', lambda *args, **kwargs:
                        SimpleNamespace(returncode=0, stdout='not-found\n'))
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    with ledger.ledger() as state:
        state['waiting'] = {'old-bench.service': {'priority': 'low', 'since': 1.0, 'budget': GIB, 'requeued': True}}
        state['family_peaks'] = {'fam-x': 100 * GIB}
    assert ledger.cancel(type('A', (), {'unit': 'old-bench'})()) == 0
    assert ledger.cancel(type('A', (), {'unit': 'old-bench'})()) == 1
    ledger.reset_peak(type('A', (), {'family': 'fam-x', 'to_gb': 88.0})())
    with ledger.ledger() as state:
        assert state['waiting'] == {} and state['family_peaks']['fam-x'] == 88 * GIB
        assert [e['event'] for e in state['events']] == ['cancelled', 'reset-peak']
    ledger.reset_peak(type('A', (), {'family': 'fam-x', 'to_gb': None})())
    with ledger.ledger() as state:
        assert 'fam-x' not in state['family_peaks']


def test_cancel_stops_renewing_detached_waiter_before_removing_queue_entry(monkeypatch, tmp_path):
    from types import SimpleNamespace
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    with ledger.ledger() as state:
        state['waiting'] = {'render.service': {'priority': 'low', 'since': 1, 'budget': GIB}}
        state['claims'] = {'training.service': {'budget': 100 * GIB}}
    calls = []

    def systemctl(command, **kwargs):
        calls.append(command)
        if command[2] == 'show':
            return SimpleNamespace(returncode=0, stdout='loaded\n')
        assert command == ['systemctl', '--user', 'stop', 'render-waiter.service']
        # Simulate the last poll refreshing its request while systemd stops it.
        with ledger.ledger() as state:
            assert 'render.service' in state['waiting']
            state['waiting']['render.service']['since'] = 2
        return SimpleNamespace(returncode=0, stdout='')

    monkeypatch.setattr(ledger.subprocess, 'run', systemctl)
    assert ledger.cancel(type('A', (), {'unit': 'render.service'})()) == 0
    with ledger.ledger() as state:
        assert state['waiting'] == {}
        assert state['claims'] == {'training.service': {'budget': 100 * GIB}}
    assert len(calls) == 2


def test_a_unit_backfills_only_behind_a_head_that_preemption_cannot_help():
    live = {'train.service': running('experiment', 100, 80, priority='high', gpu=True),
            'render.service': running('collection', 8, 0, priority='low', age=10)}
    head = {'priority': 'medium', 'budget': 12 * GIB, 'reserve': 8 * GIB}
    assert not ledger.head_blocked(live, 30 * GIB, head)  # fits: the room is the head's
    assert not ledger.head_blocked(live, 15 * GIB, head)  # preempting the render makes it fit
    assert ledger.head_blocked({'train.service': live['train.service']}, 15 * GIB, head)  # only a high unit to blame


def test_a_backfilled_unit_is_not_preempted_for_the_same_head_within_its_hold():
    now = 10000.0
    fresh = dict(running('collection', 8, 2, priority='low'), admitted=now - 10, backfilled_behind='bench.service')
    head = {'priority': 'medium', 'budget': 12 * GIB, 'reserve': 8 * GIB}
    live = {'render.service': fresh}
    assert ledger.preemption_plan(live, 18 * GIB, head, head='bench.service', now=now) == []  # held for its head
    assert ledger.preemption_plan(live, 18 * GIB, head, head='other.service', now=now) == ['render.service']  # new head
    later = now + ledger.BACKFILL_HOLD + 1
    assert ledger.preemption_plan(live, 18 * GIB, head, head='bench.service', now=later) == ['render.service']
    live['train.service'] = running('experiment', 100, 80, priority='high', gpu=True)
    assert ledger.victim(live, True, 1.15)[0] == 'render.service'  # floor pressure ignores the hold


def guard_env(monkeypatch, tmp_path, available, usage):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'CHECKPOINT_WRITES', str(tmp_path / 'none'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 0)
    monkeypatch.setattr(ledger, 'mem_available', lambda: available[0])
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: usage.get(unit))
    monkeypatch.setattr(ledger, 'container_running', lambda n: False)
    monkeypatch.setattr(ledger, 'unit_containers', lambda unit, command=None, extra=(): [])
    calls = []
    monkeypatch.setattr(ledger, 'terminate', lambda unit, container: calls.append(('term', unit)))
    monkeypatch.setattr(ledger, 'kill', lambda unit, container: calls.append(('kill', unit)))
    monkeypatch.setattr(ledger, 'forget_failure', lambda unit: calls.append(('forget', unit)))
    monkeypatch.setattr(ledger, 'stop_containers', lambda containers, seconds=10: None)
    return calls


def test_a_swinging_trainer_does_not_livelock_backfill_and_preemption(monkeypatch, tmp_path):
    # 2026-10-12: Mellum v4 (high, 99.5 GB) swung between 60 and 90 GB; renders backfilled behind a medium bench
    # were preempted for it and relaunched again and again, neither making progress.
    available, usage = [20 * GIB], {}
    calls = guard_env(monkeypatch, tmp_path, available, usage)
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    active = set()
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active' if unit in active else 'inactive', ''))
    now = [10000.0]
    monkeypatch.setattr(ledger, 'time', type('T', (), {'time': staticmethod(lambda: now[0]),
                                                       'sleep': staticmethod(lambda s: None)}))
    usage['train.service'] = 90 * GIB
    spec = {'unit': 'render.service', 'budget': 4 * GIB, 'cls': 'collection', 'command': ['x'], 'priority': 'low',
            'resumable': True, 'reserve': 8 * GIB}
    with ledger.ledger() as state:
        state['claims']['train.service'] = dict(running('experiment', 100, 0, priority='high', gpu=True), admitted=1.0,
                                                resumable=False)
        state['waiting'] = {
            'bench.service': {'priority': 'medium', 'since': 9000.0, 'seen': now[0], 'budget': 12 * GIB, 'reserve': 8 * GIB},
            'render.service': {'priority': 'low', 'since': 9000.0, 'requeued': True, 'not_before': now[0] - 1,
                               'budget': 4 * GIB, 'reserve': 8 * GIB, 'spec': spec}}
    args = type('A', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 0, 'once': True})()
    # trainer at 90 GB: the bench cannot fit and nothing it may preempt helps, so the render backfills
    ledger.guard(args)
    assert launched == ['render.service'] and calls == []
    active.add('render.service')
    usage['render.service'] = 0
    with ledger.ledger() as state:
        assert state['claims']['render.service']['backfilled_behind'] == 'bench.service'
        state['waiting']['bench.service']['seen'] = now[0]
    # trainer drops to 70 GB (19 GiB free after reservations, 23 without the ramping render, the bench needs 20):
    # stopping the fresh render would let the bench fit, but the render is held for that head
    available[0], usage['train.service'] = 38 * GIB, 70 * GIB
    for _ in range(5):
        now[0] += 30
        with ledger.ledger() as state:
            state['waiting']['bench.service']['seen'] = now[0]
        ledger.guard(args)
    assert calls == []
    # after its hold the head's situation still says preempt: now it is preempted
    now[0] += ledger.BACKFILL_HOLD
    available[0] = 35 * GIB  # 19 GiB free, 20 without the (ramped-up) render
    with ledger.ledger() as state:
        state['waiting']['bench.service']['seen'] = now[0]
    ledger.guard(args)
    assert calls == [('term', 'render.service')]


def test_run_does_not_backfill_into_room_the_head_is_about_to_get(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 0)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 30 * GIB)
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: 0)
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    now = ledger.time.time()
    with ledger.ledger() as state:  # the head (12 + 8 reserve) fits in 30 GiB: a backfill would only take its room
        state['waiting'] = {'bench.service': {'priority': 'medium', 'since': now - 60, 'seen': now,
                                              'budget': 12 * GIB, 'reserve': 8 * GIB}}

    def args(unit, budget):
        return type('A', (), {'cuda_budget_gb': None, 'budget_gb': budget, 'reserve_gb': 8, 'unit': unit, 'priority': 'low', 'cls': 'collection',
                              'wait': 0, 'resumable': True, 'host_max_gb': None, 'oom_policy': 'stop', 'workdir': '.',
                              'env': [], 'stop_seconds': None, 'command': ['x'], 'hold_budget': False,
                              'container': []})()
    with pytest.raises(SystemExit):
        ledger.run(args('render', 8))
    assert launched == []
    with ledger.ledger() as state:  # a head that needs more than the machine can give: the render backfills
        state['waiting'] = {'bench.service': {'priority': 'medium', 'since': now - 60, 'seen': ledger.time.time(),
                                              'budget': 90 * GIB, 'reserve': 8 * GIB}}
    ledger.run(args('render', 8))
    assert launched == ['render.service']
    with ledger.ledger() as state:
        assert state['claims']['render.service']['backfilled_behind'] == 'bench.service'


def test_a_preempted_unit_killed_after_its_grace_is_not_left_as_a_failure(monkeypatch, tmp_path):
    available, usage = [30 * GIB], {'render.service': 0}
    calls = guard_env(monkeypatch, tmp_path, available, usage)
    monkeypatch.setattr(ledger, 'launch', lambda spec: 0)
    active = {'render.service'}
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active' if unit in active else 'inactive', ''))
    now = [10000.0]
    monkeypatch.setattr(ledger, 'time', type('T', (), {'time': staticmethod(lambda: now[0]),
                                                       'sleep': staticmethod(lambda s: steps.pop(0)())}))
    spec = {'unit': 'render.service', 'budget': 8 * GIB, 'cls': 'collection', 'command': ['x'], 'priority': 'low',
            'resumable': True, 'reserve': 8 * GIB}
    with ledger.ledger() as state:
        state['claims']['render.service'] = dict(ledger.claim_for(spec, now=now[0] - 3), used=0)
        state['waiting'] = {'bench.service': {'priority': 'medium', 'since': 9000.0, 'seen': now[0],
                                              'budget': 20 * GIB, 'reserve': 8 * GIB}}

    def advance():
        now[0] += 10  # past the 5 s minimum grace: the guard kills it

    def exited():
        now[0] += 2
        active.discard('render.service')

    def done():
        raise StopIteration
    steps = [advance, exited, done]
    args = type('A', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 0, 'once': False, 'emergency_gb': 3})()
    with pytest.raises(StopIteration):
        ledger.guard(args)
    assert calls == [('term', 'render.service'), ('kill', 'render.service'), ('forget', 'render.service')]


def test_a_declared_or_wrapper_started_container_is_charged_to_its_unit(monkeypatch, tmp_path):
    # 2026-10-12: a wrapper's view-ask container used 12.9 GiB while its claim (run --container) read 0
    unit_cg, container_cg = tmp_path / 'unit', tmp_path / 'container'
    for path, current, procs in ((unit_cg, 0, '10\n'), (container_cg, 13 * GIB, '20\n')):
        path.mkdir()
        (path / 'memory.current').write_text(str(current))
        (path / 'cgroup.procs').write_text(procs)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('active', '/../../..' + str(unit_cg)))
    inspected = []

    def docker(cmd, **_kwargs):  # docker inspect of several names: only running containers count, each once
        inspected.append(cmd[4:])
        out = ''.join(f'{"abc" if n in ("viewask-ctr", "viewask") else "zzz"} {"true" if n != "stale" else "false"}\n'
                      for n in cmd[4:] if n != 'missing')
        return type('R', (), {'stdout': out, 'returncode': 0})()
    monkeypatch.setattr(ledger.subprocess, 'run', docker)
    real = ledger.cgroup_usage
    monkeypatch.setattr(ledger, 'cgroup_usage', lambda root, gpu: real(
        str(container_cg) if root.endswith('docker-abc.scope') else str(unit_cg) if 'unit' in root else root + '/none', gpu))
    monkeypatch.setattr(ledger, 'unit_containers', lambda unit, command=None, extra=(), cgroup=None:
                        [*extra, unit.removesuffix('.service')])
    state = {'claims': {'viewask.service': dict(claim('collection', 30, 0, ledger.time.time()),
                                                command=['wrapper.sh'], spec={'containers': ['viewask-ctr']})},
             'events': []}
    live = ledger.live_claims(state, {})
    assert live['viewask.service']['used'] == 13 * GIB  # both names resolve to one container, counted once
    assert inspected[0] == ['viewask-ctr', 'viewask']
    assert ledger.container_cgroups(['stale', 'missing']) == []


def test_a_high_head_that_cannot_fit_even_after_every_preemption_is_reported_loudly(monkeypatch, tmp_path):
    monkeypatch.setattr(ledger, 'mem_total', lambda: 121 * GIB)
    live = {'render.service': running('collection', 30, 13, priority='low'),
            'teacher.service': dict(running('service', 20, 18), resumable=False)}
    head = {'priority': 'high', 'budget': 99 * GIB, 'reserve': 8 * GIB}
    why = ledger.unreachable(live, 70 * GIB, head, available=80 * GIB)
    assert why['need_gb'] == 107 and why['obtainable_gb'] == round((70 + 13 + 4.25) * 1.0, 1)
    assert why['blocked_by'][0]['unit'] == 'teacher.service' and why['outside_ledger_gb'] == 121 - 80 - 31
    assert ledger.unreachable(live, 95 * GIB, head, available=100 * GIB) is None  # preempting the render suffices
    # the guard writes one event per head and interval, and keeps backfilling (backfills stay preemptible)
    available = [80 * GIB]
    calls = guard_env(monkeypatch, tmp_path, available, {'teacher.service': 18 * GIB})
    monkeypatch.setattr(ledger, 'launch', lambda spec: 0)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('inactive', ''))
    now = ledger.time.time()
    with ledger.ledger() as state:
        state['claims']['teacher.service'] = dict(running('service', 20, 18), resumable=False)
        state['waiting'] = {'v4.service': {'priority': 'high', 'since': now, 'seen': now, 'budget': 99 * GIB,
                                           'reserve': 8 * GIB}}
    args = type('A', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 0, 'once': True})()
    ledger.guard(args)
    ledger.guard(args)  # a new guard process (once=True) starts its own warning clock
    with ledger.ledger() as state:
        events = [e for e in state['events'] if e['event'] == 'head cannot fit']
    assert len(events) == 2 and events[0]['unit'] == 'v4.service' and calls == []


def test_a_high_head_is_not_held_off_by_a_fresh_backfill():
    now = 10000.0
    fresh = dict(running('collection', 8, 0, priority='low'), admitted=now - 10, backfilled_behind='v4.service')
    head = {'priority': 'high', 'budget': 12 * GIB, 'reserve': 8 * GIB}
    assert ledger.preemption_plan({'r.service': fresh}, 18 * GIB, head, head='v4.service', now=now) == ['r.service']


def test_the_default_reserve_is_a_quarter_of_the_budget_between_1_and_8_gib():
    assert ledger.default_reserve(2 * GIB) == GIB  # plan-only proof
    assert ledger.default_reserve(12 * GIB) == 3 * GIB
    assert ledger.default_reserve(100 * GIB) == 8 * GIB
    assert ledger.spec_reserve({'reserve': 8 * GIB}, 4 * GIB) == GIB  # spec from before: the default applies
    assert ledger.spec_reserve({'reserve': 8 * GIB, 'reserve_explicit': True}, 4 * GIB) == 8 * GIB


def test_small_jobs_start_beside_a_big_trainer_with_proportional_reserves(monkeypatch, tmp_path):
    # 2026-10-12: ~8 GB headroom beside Mellum v4; 2-12 GB jobs each waited for budget + a flat 8 GB reserve
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 0)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 8 * GIB)
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: 0)
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec) or 0)

    def args(unit, budget, reserve=None):
        return type('A', (), {'cuda_budget_gb': None, 'budget_gb': budget, 'reserve_gb': reserve, 'unit': unit, 'priority': 'medium',
                              'cls': 'experiment', 'wait': 0, 'resumable': True, 'host_max_gb': None,
                              'oom_policy': 'stop', 'workdir': '.', 'env': [], 'stop_seconds': None, 'command': ['x'],
                              'hold_budget': False, 'container': []})()
    ledger.run(args('plan-only', 2))
    assert launched[-1]['reserve'] == GIB and not launched[-1]['reserve_explicit']
    with pytest.raises(SystemExit):
        ledger.run(args('explicit', 2, reserve=8))  # an explicit reserve still applies
    with ledger.ledger() as state:  # a requeued spec takes the default for its budget
        requeued = {'claims': {'p.service': dict(state['claims']['plan-only.service'])}, 'events': []}
    assert ledger.requeue_spec(requeued, 'p.service') and requeued['waiting']['p.service']['reserve'] == GIB


def test_detached_waiter_runs_as_its_own_unit_without_the_detach_flag():
    argv = ['scripts/memory_ledger.py', 'run', '--unit', 'job-1', '--budget-gb', '8', '--detach', '--wait', '3600',
            '--', 'sh', '-c', 'echo --detach']
    command = ledger.detached_waiter_command(argv, 'job-1.service')
    assert command[:5] == ['systemd-run', '--user', '--quiet', '--collect', '--unit']
    assert command[5] == 'job-1-waiter'
    assert '--expand-environment=no' in command[:command.index('--working-directory')]
    inner = command[command.index('--working-directory') + 2:]
    assert inner[2:] == ['run', '--unit', 'job-1', '--budget-gb', '8', '--wait', '3600', '--', 'sh', '-c', 'echo --detach']


def test_cgroup_balloon_room_honors_parent_limit_and_unknown_membership(tmp_path):
    root=tmp_path/'cgroups'; child=root/'app'/'job'; child.mkdir(parents=True)
    for path,maximum,used in [(root,'max',0),(root/'app',2*GIB,GIB),(child,8*GIB,GIB)]:
        (path/'memory.max').write_text(str(maximum));(path/'memory.current').write_text(str(used))
    membership=tmp_path/'membership';membership.write_text('0::/app/job\n')
    assert ledger.cgroup_balloon_headroom(str(root),str(membership))==3*GIB//4
    assert ledger.cgroup_balloon_headroom(str(root),str(tmp_path/'missing'))==0
    # Actual host v2 roots expose controllers, not a memory.max file.
    (root/'memory.max').unlink();(root/'cgroup.controllers').write_text('memory cpu')
    assert ledger.cgroup_balloon_headroom(str(root),str(membership))==3*GIB//4


@pytest.mark.parametrize('room,expected',[(GIB//2,0),(5*GIB//2,2),([3*GIB,3*GIB,GIB//4],1)])
def test_cache_balloon_never_rounds_small_cgroup_room_up_to_a_gib(monkeypatch,room,expected):
    from types import SimpleNamespace
    monkeypatch.setattr(ledger,'inactive_file',lambda:64*GIB)
    monkeypatch.setattr(ledger,'mem_available',lambda:100*GIB)
    remaining=iter(room) if isinstance(room,list) else None
    monkeypatch.setattr(ledger,'cgroup_balloon_headroom',lambda:next(remaining) if remaining else room)
    allocated=[]
    class Chunk:
        def __init__(self):self.closed=False
        def __setitem__(self,key,value):pass
        def close(self):self.closed=True
    def allocate(*args):
        chunk=Chunk();allocated.append(chunk);return chunk
    monkeypatch.setattr(ledger,'mmap',SimpleNamespace(mmap=allocate,PAGESIZE=GIB))
    assert REAL_BALLOON_RECLAIM()==expected
    assert len(allocated)==expected and all(chunk.closed for chunk in allocated)


def test_immediate_rejected_request_is_never_published_to_preemption_guard(monkeypatch):
    from contextlib import contextmanager
    from types import SimpleNamespace
    import copy
    state={'claims':{},'events':[]};committed=[]
    @contextmanager
    def transaction():
        yield state
        committed.append(copy.deepcopy(state.get('waiting',{})))
    monkeypatch.setattr(ledger,'ledger',transaction)
    monkeypatch.setattr(ledger,'mem_free',lambda:100*GIB)
    monkeypatch.setattr(ledger,'mem_total',lambda:128*GIB)
    monkeypatch.setattr(ledger,'reclaimable',lambda:0)
    monkeypatch.setattr(ledger,'gpu_usage',lambda:{})
    monkeypatch.setattr(ledger,'headroom',lambda *_:(0,{}))
    args=SimpleNamespace(cuda_budget_gb=None,budget_gb=24,reserve_gb=6,unit='rejected',priority='high',
                         cls='experiment',wait=0,resumable=True)
    with pytest.raises(SystemExit,match='not admitted'):
        ledger.run(args)
    assert committed==[{}]


@pytest.mark.parametrize('entry_expired', [False, True])
def test_cancel_prevents_foreground_waiter_resurrection(monkeypatch, tmp_path, entry_expired):
    from types import SimpleNamespace
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'headroom', lambda state, gpu, usage=None: (0, {}))
    monkeypatch.setattr(ledger, 'learned_budget', lambda state, unit, budget: budget)
    monkeypatch.setattr(ledger.subprocess, 'run', lambda *a, **kw:
                        SimpleNamespace(returncode=0, stdout='not-found\n'))
    launches = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launches.append(spec) or 0)
    args = SimpleNamespace(unit='cancel-me', budget_gb=1, cuda_budget_gb=None,
                           reserve_gb=1, priority='low', cls='collection', wait=3600,
                           resumable=False)
    sleeps = []

    def cancel_while_waiting(seconds):
        sleeps.append(seconds)
        assert sleeps == [ledger.RUN_POLL_SECONDS]
        with ledger.ledger() as state:
            assert 'cancel-me.service' in state['waiting']
            if entry_expired:
                state['waiting'].pop('cancel-me.service')
        assert ledger.cancel(SimpleNamespace(unit='cancel-me')) == int(entry_expired)

    monkeypatch.setattr(ledger.time, 'sleep', cancel_while_waiting)
    with pytest.raises(SystemExit, match='admission request cancelled'):
        ledger.run(args)
    with ledger.ledger() as state:
        assert state['waiting'] == {} and state['claims'] == {}
        assert state['cancel_generations']['cancel-me.service'] == 1
    assert launches == []


def test_fresh_same_unit_retry_survives_old_waiter_cancellation(monkeypatch, tmp_path):
    from types import SimpleNamespace
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'learned_budget', lambda state, unit, budget: budget)
    monkeypatch.setattr(ledger.subprocess, 'run', lambda *a, **kw:
                        SimpleNamespace(returncode=0, stdout='not-found\n'))
    free = [0]
    monkeypatch.setattr(ledger, 'headroom', lambda state, gpu, usage=None: (free[0], {}))
    launches = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launches.append(spec) or 0)
    args = SimpleNamespace(unit='retry', budget_gb=1, cuda_budget_gb=None,
                           reserve_gb=1, priority='low', cls='collection', wait=3600,
                           resumable=False, host_max_gb=None, oom_policy='stop', workdir='.',
                           env=[], stop_seconds=None, command=['new-job'], hold_budget=False, container=[])

    def cancel_and_retry(seconds):
        assert seconds == ledger.RUN_POLL_SECONDS
        assert ledger.cancel(SimpleNamespace(unit='retry')) == 0
        # A second cancellation with no entry must also be durable.
        assert ledger.cancel(SimpleNamespace(unit='retry')) == 1
        free[0] = 100 * GIB
        ledger.run(args)

    monkeypatch.setattr(ledger.time, 'sleep', cancel_and_retry)
    with pytest.raises(SystemExit, match='admission request cancelled'):
        ledger.run(args)
    with ledger.ledger() as state:
        assert state['waiting'] == {}
        assert state['claims']['retry.service']['command'] == ['new-job']
        assert state['cancel_generations']['retry.service'] == 2
    assert len(launches) == 1


def test_stopped_unit_survivors_are_killed_only_when_same_process(capsys):
    import subprocess
    import sys
    proc = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])
    try:
        start = ledger.process_start(proc.pid)
        assert start is not None
        # A reused pid (different start time) is left alone.
        assert ledger.sweep_survivors('u.service', {proc.pid: start + 1}) == []
        assert proc.poll() is None
        assert ledger.sweep_survivors('u.service', {proc.pid: start}) == [proc.pid]
        proc.wait(timeout=10)
        assert proc.returncode == -9
        assert 'survivor_killed' in capsys.readouterr().out
        assert ledger.sweep_survivors('u.service', {proc.pid: start}) == []  # already gone
    finally:
        proc.kill()
        proc.wait()


def test_floor_does_not_stop_the_sole_unit_within_its_budget():
    # 2026-10-30: lower units were stopped, freeing nothing; the RL runner within its budget must survive the floor
    live = {'rl.service': running('experiment', 105, 103, priority='high', age=9000)}
    assert ledger.victim(live, True, 1.15) == (None, None)
    assert ledger.victim(live, True, 1.15, emergency=True)[0] == 'rl.service'
    live['render.service'] = running('collection', 6, 3, priority='low', age=10)
    assert ledger.victim(live, True, 1.15)[0] == 'render.service'
    live['rl2.service'] = running('experiment', 8, 4, priority='high', age=10)
    del live['render.service']
    assert ledger.victim(live, True, 1.15)[0] is not None  # two units: stopping one protects the other
    del live['rl2.service']
    live['rl.service']['used'] = 107 * GIB  # 2% past its budget, within the overshoot (18:34 the same day): kept
    assert ledger.victim(live, True, 1.15) == (None, None)
    live['rl.service']['used'] = 125 * GIB  # past the overshoot: stopped as over budget
    assert ledger.victim(live, True, 1.15)[0] == 'rl.service'


@pytest.mark.parametrize('priority,expected', [
    ('low', ['IOSchedulingClass=idle']),
    ('medium', ['IOSchedulingClass=best-effort', 'IOSchedulingPriority=4']),
    ('high', ['IOSchedulingClass=best-effort', 'IOSchedulingPriority=0']),
])
def test_launch_prioritizes_training_io_above_bulk_conversion(monkeypatch, priority, expected):
    seen = []
    monkeypatch.setattr(ledger.subprocess, 'run', lambda cmd, **k: seen.append(cmd) or type('R', (), {'returncode': 0})())
    spec = {'unit': 'u.service', 'budget': GIB, 'priority': priority, 'oom_policy': 'stop',
            'workdir': '.', 'env': [], 'command': ['true'], 'stop_seconds': 5}
    ledger.launch(spec)
    command = next(c for c in seen if c[0] == 'systemd-run')
    assert all(item in command for item in expected)


def test_stop_grace_follows_the_family_s_own_recent_write_rate():
    hdd = [{'unit': 'grpo-v4-run2', 'bytes': 21e9, 'seconds': 350} for _ in range(5)]
    nvme = [{'unit': 'grpo-v4-run2', 'bytes': 21e9, 'seconds': 70} for _ in range(5)]
    other = [{'unit': 'natlang-mellum-qat-foundation-150000', 'bytes': 47e9, 'seconds': 250}]
    rates = ledger.family_write_throughput(hdd + nvme + other)
    assert rates[ledger.family('grpo-v4-run2.service')] == 21e9 / 70     # the last writes: staged on the NVMe
    sizes = ledger.family_state_bytes(hdd + nvme + other)
    grace = ledger.grace_seconds('grpo-v4-run2.service', {}, sizes, rates)
    assert grace == ledger.GRACE_SLACK + ledger.GRACE_MARGIN * 70
    # a family without writes of its own falls back to the all-writer median
    assert ledger.grace_seconds('natlang-unknown-210556.service', {}, {'natlang-unknown': 1e9}, rates) == \
        ledger.GRACE_SLACK + ledger.GRACE_MARGIN * 1e9 / rates[None]


# Conservative backfill (2026-11-23: a 32 GB medium head waited 4 h while same-priority jobs took each freed GB; the
# 1 GB storage sweep, a --no-resumable service, failed 12 times on its wait timeout behind it).
HELD_HEAD = {'priority': 'medium', 'budget': 32 * GIB, 'reserve': 8 * GIB}


def backfill_fixture():
    """A high non-resumable collection holds the machine: the medium head (40 GiB need) cannot fit even with
    preemption, 10 GiB are free, its shortfall is 30 GiB and a quarter of that (7.5 GiB) may be lent."""
    return {'collect.service': dict(running('experiment', 74, 74, priority='high'), resumable=False)}


def job(budget, priority='medium', resumable=True, reserve=1):
    return {'budget': int(budget * GIB), 'reserve': int(reserve * GIB), 'priority': priority, 'resumable': resumable}


def test_a_small_unit_backfills_behind_a_blocked_head_and_a_large_one_does_not(monkeypatch):
    monkeypatch.delenv('NATLANG_LEDGER_BACKFILL', raising=False)
    live = backfill_fixture()
    assert ledger.head_blocked(live, 10 * GIB, HELD_HEAD, 'held.service')
    sweep = job(1, priority='low', resumable=False)  # the storage sweep: a non-resumable low service
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, sweep) == 'lent'
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, job(6)) == 'lent'  # same priority, small
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, job(8)) is None  # beyond a quarter of 30
    assert ledger.may_backfill(live, 30 * GIB, 'held.service', HELD_HEAD, job(17, reserve=4)) is None  # 17 > 25/4
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, job(10)) is None  # does not fit at all
    # a lower-priority resumable job the head can preempt later may take what fits, whatever its size
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, job(8, priority='low')) == 'reclaimable'


def test_lending_is_bounded_by_what_is_already_lent_and_shrinks_as_the_head_nears_its_start(monkeypatch):
    monkeypatch.delenv('NATLANG_LEDGER_BACKFILL', raising=False)
    live = backfill_fixture()
    live['bench.service'] = dict(running('experiment', 6, 6, priority='medium'), backfilled_behind='held.service')
    # 4 GiB free with the 6 GiB backfill running: the head's own shortfall is still 30, 7.5 - 6 = 1.5 may be lent
    assert ledger.backfill_allowance(live, 4 * GIB, 'held.service', HELD_HEAD) == int(1.5 * GIB)
    assert ledger.may_backfill(live, 4 * GIB, 'held.service', HELD_HEAD, job(1, resumable=False)) == 'lent'
    assert ledger.may_backfill(live, 4 * GIB, 'held.service', HELD_HEAD, job(2)) is None
    # a reclaimable backfill (low, resumable) is not lent: the head takes it back by preemption
    live['render.service'] = dict(running('collection', 6, 6, priority='low'), backfilled_behind='held.service')
    assert set(ledger.lent_to_backfill(live, 'held.service', HELD_HEAD)) == {'bench.service'}
    del live['render.service']
    # the collection shrinks: 30 GiB free, the head's own shortfall is 4 GiB and 6 are lent: nothing more is lent,
    # although a 1 GiB job fits easily
    live['collect.service'] = dict(running('experiment', 54, 54, priority='high'), resumable=False)
    assert ledger.backfill_allowance(live, 30 * GIB, 'held.service', HELD_HEAD) < 0
    assert ledger.may_backfill(live, 30 * GIB, 'held.service', HELD_HEAD, job(1, resumable=False)) is None
    # a different head has its own allowance: the bench was lent against the old one
    assert ledger.lent_to_backfill(live, 'other.service', HELD_HEAD) == {}


def test_a_head_that_fits_is_admitted_and_only_spare_room_backfills(monkeypatch):
    monkeypatch.delenv('NATLANG_LEDGER_BACKFILL', raising=False)
    live = backfill_fixture()
    order = [('held.service', HELD_HEAD), ('small.service', job(1))]
    assert ledger.may_start(order, 'held.service', False, ledger.fits(44 * GIB, 32 * GIB, 8 * GIB))
    # with 44 GiB free the head fits: a 1 GiB job leaves its 40 GiB need, a 6 GiB job would not
    assert ledger.may_backfill(live, 44 * GIB, 'held.service', HELD_HEAD, job(1)) == 'spare'
    assert ledger.may_backfill(live, 44 * GIB, 'held.service', HELD_HEAD, job(6)) is None
    # a head the guard can make fit by preempting a low unit is not blocked: no lending into its room
    live['render.service'] = running('collection', 30, 30, priority='low')
    assert not ledger.head_blocked(live, 10 * GIB, HELD_HEAD, 'held.service')
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, job(1, resumable=False)) is None


def test_legacy_backfill_restores_the_earlier_rule(monkeypatch):
    monkeypatch.setenv('NATLANG_LEDGER_BACKFILL', 'legacy')
    live = backfill_fixture()
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, job(8)) == 'legacy'  # same priority, any size
    assert ledger.may_backfill(live, 10 * GIB, 'held.service', HELD_HEAD, job(1, resumable=False)) is None
    assert ledger.may_backfill(live, 44 * GIB, 'held.service', HELD_HEAD, job(1)) is None  # head fits: no spare path


@pytest.mark.parametrize('mode,starves', [('conservative', False), ('legacy', True)])
def test_a_stream_of_same_priority_jobs_does_not_starve_the_head(monkeypatch, mode, starves):
    # The blocker shrinks by 2 GiB per poll and a new 2 GiB same-priority resumable job asks each poll; admitted jobs
    # never end (the worst case). Without backfill the head (40 GiB need) fits once the blocker is down to 60 GiB
    # (poll 15). Conservative backfill lends at most a quarter of the initial 30 GiB shortfall, so the head starts
    # within ceil(7.5 / 2) = 4 polls of that; the earlier rule admitted every job and the head never started.
    monkeypatch.setenv('NATLANG_LEDGER_BACKFILL', mode)
    for head_priority in ('medium', 'high'):
        head = dict(HELD_HEAD, priority=head_priority)
        live, admitted_at = {}, None
        for step in range(60):
            blocker = max(0, 90 - 2 * step)
            live['collect.service'] = dict(running('experiment', blocker, blocker, priority='high'), resumable=False)
            free = 100 * GIB - sum(c['used'] for c in live.values())
            if ledger.fits(free, head['budget'], head['reserve']):
                admitted_at = step
                break
            if ledger.may_backfill(live, free, 'held.service', head, job(2, priority=head_priority)):
                live[f'job{step}.service'] = dict(running('experiment', 2, 2, priority=head_priority),
                                                  backfilled_behind='held.service')
        backfills = len(live) - 1
        if starves:
            assert admitted_at is None
        else:
            assert 1 <= backfills <= 3 and admitted_at is not None and admitted_at <= 15 + 4, (backfills, admitted_at)


def test_run_admits_a_non_resumable_service_behind_a_blocked_head_and_status_shows_it(monkeypatch, tmp_path, capsys):
    monkeypatch.delenv('NATLANG_LEDGER_BACKFILL', raising=False)
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 0)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 10 * GIB)
    monkeypatch.setattr(ledger, 'cuda_free_bytes', lambda: None)
    monkeypatch.setattr(ledger, 'orphans', lambda live, gpu: {})
    usage = {'collect.service': 74 * GIB, 'sweep.service': 0}
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False:
                        usage.get(unit))
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    now = ledger.time.time()
    with ledger.ledger() as state:
        state['claims']['collect.service'] = dict(running('experiment', 74, 74, priority='high'), resumable=False,
                                                  command=['collect'])
        state['waiting'] = {'held.service': dict(HELD_HEAD, since=now - 3600, seen=now)}

    def args(unit, budget, priority, resumable, cls='experiment'):
        return type('A', (), {'cuda_budget_gb': None, 'budget_gb': budget, 'reserve_gb': 1, 'unit': unit,
                              'priority': priority, 'cls': cls, 'wait': 0, 'resumable': resumable,
                              'host_max_gb': None, 'oom_policy': 'stop', 'workdir': '.', 'env': [],
                              'stop_seconds': None, 'command': ['x'], 'hold_budget': False, 'container': []})()
    with pytest.raises(SystemExit):  # a large same-priority job would delay the head
        ledger.run(args('big', 8, 'medium', True))
    ledger.run(args('sweep', 1, 'low', False, cls='service'))
    assert launched == ['sweep.service']
    capsys.readouterr()
    ledger.status(type('A', (), {})())
    report = ledger.json.loads(capsys.readouterr().out)
    assert report['backfill_mode'] == 'conservative' and report['backfilled'] == ['sweep.service']
    assert report['claims']['sweep.service']['backfilled_behind'] == 'held.service'
    assert report['claims']['sweep.service']['backfill'] == 'lent'
    head = report['waiting'][0]
    assert head['unit'] == 'held.service' and head['lent_gb'] == 1.0 and head['backfill_allowance_gb'] == 6.5  # 7.5 - 1


def test_the_guard_relaunches_a_requeued_same_priority_unit_only_within_the_heads_allowance(monkeypatch, tmp_path):
    monkeypatch.delenv('NATLANG_LEDGER_BACKFILL', raising=False)
    available, usage = [10 * GIB], {'collect.service': 74 * GIB}
    calls = guard_env(monkeypatch, tmp_path, available, usage)
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('inactive', ''))
    now = ledger.time.time()

    def requeued(unit, budget):
        spec = {'unit': unit, 'budget': budget * GIB, 'cls': 'experiment', 'command': ['x'], 'priority': 'medium',
                'resumable': True, 'reserve': GIB, 'reserve_explicit': True}
        return {'priority': 'medium', 'since': now, 'requeued': True, 'not_before': now - 1, 'budget': budget * GIB,
                'reserve': GIB, 'spec': spec}
    with ledger.ledger() as state:
        state['claims']['collect.service'] = dict(running('experiment', 74, 74, priority='high'), resumable=False)
        state['waiting'] = {'held.service': dict(HELD_HEAD, since=now - 3600, seen=now),
                            'big.service': requeued('big.service', 8), 'small.service': requeued('small.service', 4)}
    ledger.guard(type('A', (), {'floor_gb': 8, 'overshoot': 1.15, 'interval': 0, 'once': True})())
    assert launched == ['small.service'] and calls == []  # 10 GiB free, allowance 7.5: big is skipped
    with ledger.ledger() as state:
        assert state['claims']['small.service']['backfill'] == 'lent'
        assert state['events'][-1]['backfilled_behind'] == 'held.service'


def test_readonly_ownership_survives_requeue_without_gpu_or_state_mutation(tmp_path):
    import json
    path=tmp_path/'ledger.json'
    state={'schema':'natlang.memory-ledger/1','claims':{'admitted.service':{}},'waiting':{
        'preempted.service':{'priority':'low','since':1,'requeued':True},
        'fresh.service':{'priority':'low','since':2,'seen':1000},
        'expired.service':{'priority':'low','since':3,'seen':1}}}
    path.write_text(json.dumps(state));before=path.read_bytes()
    assert ledger.owned_units(path,now=1001)=={'admitted.service','preempted.service','fresh.service'}
    assert ledger.unit_owned('preempted',path,now=1001)
    assert ledger.unit_owned('admitted.service',path,now=1001)
    assert not ledger.unit_owned('expired',path,now=1001)
    assert path.read_bytes()==before
    assert ledger.owned_units(tmp_path/'missing')==set()


def test_ownership_lookup_never_calls_unknown_state_empty(tmp_path):
    path=tmp_path/'ledger.json';path.write_text('{broken')
    with pytest.raises(ValueError):ledger.owned_units(path)
    path.write_text('{"schema":"unrecognized"}')
    with pytest.raises(ValueError):ledger.unit_owned('future',path)


def test_dgx_default_applies_to_old_implicit_specs_and_queued_relaunches(monkeypatch):
    monkeypatch.setattr(ledger, 'has_gb10', lambda: True)
    for budget in (2, 12, 100):
        assert ledger.default_reserve(budget * GIB) == 15 * GIB
    legacy = {'reserve': GIB}
    assert ledger.spec_reserve(legacy, 3 * GIB) == 15 * GIB
    explicit = {'reserve': 2 * GIB, 'reserve_explicit': True}
    assert ledger.spec_reserve(explicit, 3 * GIB) == 2 * GIB
    entries = {
        'old.service': {'spec': legacy, 'budget': 3 * GIB, 'reserve': GIB},
        'explicit.service': {'spec': explicit, 'budget': 3 * GIB, 'reserve': 2 * GIB},
        'waiter.service': {'budget': 3 * GIB, 'reserve': GIB, 'reserve_explicit': False},
    }
    for entry in entries.values():
        entry.update(priority='low', since=1, seen=10, requeued=True)
    ordered = dict(ledger.waiting_order({'waiting': entries}, now=10))
    assert ordered['old.service']['reserve'] == 15 * GIB
    assert ordered['waiter.service']['reserve'] == 15 * GIB
    assert ordered['explicit.service']['reserve'] == 2 * GIB
    assert not ledger.fits(16 * GIB, 3 * GIB, ordered['old.service']['reserve'])


def test_reserve_policy_caches_only_verified_machine_identity(monkeypatch):
    probes = []
    monkeypatch.setattr(ledger, 'has_gb10', lambda: probes.append(True) or True)
    assert ledger.default_reserve(GIB) == 15 * GIB
    assert ledger.default_reserve(100 * GIB) == 15 * GIB
    assert probes == [True]


def test_configured_unified_memory_keeps_reserve_when_gpu_discovery_is_unavailable(monkeypatch, tmp_path):
    (tmp_path / 'machine.toml').write_text('[memory]\nunified_memory = true\n')
    def unavailable():
        raise AssertionError('configured unified-memory reserve must not depend on a healthy NVIDIA driver')
    monkeypatch.setattr(ledger, 'has_gb10', unavailable)
    assert ledger.default_reserve(3 * GIB) == 15 * GIB
    assert ledger.spec_reserve({'reserve': GIB}, 3 * GIB) == 15 * GIB
    assert ledger.spec_reserve({'reserve': 0, 'reserve_explicit': True}, GIB) == 0


def test_explicit_false_cannot_disable_the_detected_gb10_reserve(monkeypatch, tmp_path):
    (tmp_path / 'machine.toml').write_text('[memory]\nunified_memory = false\n')
    monkeypatch.setattr(ledger, 'has_gb10', lambda: True)
    assert ledger.default_reserve(3 * GIB) == 15 * GIB


@pytest.mark.parametrize('content', ['[memory]\nunified_memory = "yes"\n', 'memory = "unknown"\n', '[memory'])
def test_broken_machine_memory_configuration_fails_before_admission(tmp_path, content):
    (tmp_path / 'machine.toml').write_text(content)
    with pytest.raises(ValueError, match='machine configuration'):
        ledger.default_reserve(3 * GIB)


@pytest.fixture
def status_machine(monkeypatch, tmp_path):
    path = tmp_path / 'ledger.json'
    monkeypatch.setattr(ledger, 'STATE', str(path))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'cuda_free_bytes', lambda: None)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'orphans', lambda live, gpu: {})
    monkeypatch.setattr(ledger, 'unit_usage', lambda *args, **kw: None)
    return path


def test_status_projects_live_changes_without_rewriting_or_creating_state(status_machine, capsys):
    import json
    from types import SimpleNamespace
    path = status_machine
    # Even a missing ledger query creates no allocator lock, parent, or state.
    ledger.status(SimpleNamespace())
    assert not path.exists() and not Path(str(path) + '.lock').exists()
    capsys.readouterr()
    state = {'schema': 'natlang.memory-ledger/1', 'claims': {
        'finished.service': {'class': 'experiment', 'budget': GIB, 'admitted': 1, 'command': ['done']}},
        'events': [], 'waiting': {}}
    path.write_text(json.dumps(state)); before = path.read_bytes(); info = path.stat()
    ledger.status(SimpleNamespace())
    assert json.loads(capsys.readouterr().out)['claims'] == {}  # local finished-claim projection
    assert path.read_bytes() == before
    assert (path.stat().st_ino, path.stat().st_mtime_ns) == (info.st_ino, info.st_mtime_ns)
    assert not Path(str(path) + '.lock').exists()


@pytest.mark.parametrize('probe', ['gpu_usage', 'headroom', 'cuda_free_bytes'])
def test_blocked_status_probe_does_not_block_real_admission_or_cancel_or_clobber_them(
        status_machine, monkeypatch, probe):
    import json
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from types import SimpleNamespace
    path = status_machine
    state = {'schema': 'natlang.memory-ledger/1', 'claims': {}, 'events': [], 'waiting': {
        'remove.service': {'priority': 'low', 'since': 1, 'seen': ledger.time.time(), 'budget': GIB, 'reserve': GIB}}}
    path.write_text(json.dumps(state))
    reached, release = threading.Event(), threading.Event()
    original = getattr(ledger, probe)
    def blocked(*args, **kw):
        if threading.current_thread().name.startswith('status-observer'):
            reached.set()
            assert release.wait(10), 'test must release its blocked observer'
        return original(*args, **kw)
    monkeypatch.setattr(ledger, probe, blocked)
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec['unit']) or 0)
    monkeypatch.setattr(ledger.subprocess, 'run', lambda *args, **kw: SimpleNamespace(returncode=0, stdout='not-found\n'))
    args = SimpleNamespace(cuda_budget_gb=None, budget_gb=1, reserve_gb=1, unit='admitted', priority='high',
                           cls='experiment', wait=0, resumable=True, host_max_gb=None, oom_policy='stop',
                           workdir='.', env=[], stop_seconds=None, command=['fixture'], hold_budget=False, container=[])
    def allocate_and_cancel():
        ledger.run(args)  # real allocator transaction and actual flock; only host probes/launch are stubbed
        ledger.cancel(SimpleNamespace(unit='remove'))
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix='status-observer') as observer:
        status = observer.submit(ledger.status, SimpleNamespace())
        assert reached.wait(5)
        with ThreadPoolExecutor(max_workers=1) as allocator:
            transaction = allocator.submit(allocate_and_cancel)
            try:
                # The paused observer cannot release its probe until this assertion finishes.
                transaction.result(timeout=3)
                committed = path.read_bytes()
                current = json.loads(committed)
                assert 'admitted.service' in current['claims']
                assert 'remove.service' not in current['waiting']
                assert current['cancel_generations']['remove.service'] == 1
            finally:
                release.set()
            status.result(timeout=5)
        assert path.read_bytes() == committed  # no stale observer writeback over the new allocation
    assert launched == ['admitted.service']


def test_atomic_observation_sees_last_commit_while_a_writer_holds_lock(status_machine):
    import json
    path = status_machine
    before = {'schema': 'natlang.memory-ledger/1', 'claims': {}, 'events': []}
    path.write_text(json.dumps(before))
    with ledger.ledger() as pending:
        pending['claims']['new.service'] = {'budget': GIB}
        assert ledger.read_snapshot() == before  # no lock acquisition and no uncommitted writer state
    assert 'new.service' in ledger.read_snapshot()['claims']


def test_status_corruption_remains_an_error_before_any_probe(status_machine, monkeypatch):
    from types import SimpleNamespace
    path = status_machine; path.write_text('{broken')
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: pytest.fail('corrupt state must fail before native probes'))
    with pytest.raises(ValueError):
        ledger.status(SimpleNamespace())
    assert path.read_text() == '{broken'
    assert not Path(str(path) + '.lock').exists()


def test_a_preempted_unit_backs_off_at_most_ten_minutes_and_stale_queue_entries_are_dropped():
    """2026-11-24: a 4 GB low fill preempted three times by medium jobs doubled its backoff to 32 minutes and held the
    low queue head while 25-43 GB stood free. A preemption (stopped for a waiting higher-priority job) caps the backoff
    at REQUEUE_PREEMPT_DELAY_MAX; a stop for the unit's own memory keeps the long backoff. Non-requeued queue entries no
    run refreshed for an hour (238 from 2026-10-12 on) leave the file; requeued ones stay."""
    state = {'claims': {'fill.service': running('collection', 4, 1, priority='low')}, 'events': []}
    state['claims']['fill.service'].update(admitted=1000.0, requeue_delay=960)
    ledger.requeue_spec(state, 'fill.service', now=1100.0, preempted=True)
    assert state['waiting']['fill.service']['delay'] == ledger.REQUEUE_PREEMPT_DELAY_MAX
    ledger.requeue_spec(state, 'fill.service', now=1100.0)
    assert state['waiting']['fill.service']['delay'] == 1920
    state['waiting'].update({'old.service': {'priority': 'medium', 'since': 1.0, 'seen': 1.0, 'budget': 1},
                             'live.service': {'priority': 'low', 'since': 1.0, 'seen': 9000.0, 'budget': 1}})
    ledger.prune_stale_waiting(state, now=9000.0 + 10)
    assert sorted(state['waiting']) == ['fill.service', 'live.service']


def test_a_requeued_unit_in_its_backoff_does_not_hold_its_priority_queue_but_a_higher_one_still_precedes():
    """2026-11-24: a low fill in a 32-minute requeue backoff stayed the low queue head; a 4 GB preflight behind it could
    only backfill as spare (both needs free) and waited 23+ min with 28-31 GB free."""
    now = 10000.0
    state = {'waiting': {
        'fill.service': {'priority': 'low', 'since': 1.0, 'requeued': True, 'not_before': now + 900, 'budget': 4 * GIB,
                         'spec': {'reserve': GIB}},
        'preflight.service': {'priority': 'low', 'since': 5.0, 'seen': now, 'budget': 4 * GIB, 'reserve': GIB},
        'learner.service': {'priority': 'high', 'since': 9.0, 'requeued': True, 'not_before': now + 900,
                            'budget': 60 * GIB, 'spec': {'reserve': GIB}},
        'smoke.service': {'priority': 'medium', 'since': 2.0, 'seen': now, 'budget': GIB, 'reserve': GIB}}}
    assert [u for u, _ in ledger.waiting_order(state, now)] == \
        ['learner.service', 'smoke.service', 'preflight.service', 'fill.service']
    for entry in state['waiting'].values():
        entry['seen'] = now + 901                       # the waiting runs keep refreshing
    assert [u for u, _ in ledger.waiting_order(state, now + 901)][2:] == ['fill.service', 'preflight.service']


def test_a_yielding_collection_lowers_its_claim_so_a_waiting_stage_fits_beside_it_and_restores_it(monkeypatch, tmp_path):
    """2026-11-24: the DGX collection (74 GiB budget, ~49 GiB used) was preempted for a round's 12 GiB data step that
    fit physically: half its unspent budget (12.5 GiB) counted as reserved. Shrinking in place, it lowers its claim to
    its use (resize yield) and the step is admitted beside it; restore gives back the budget (or the guard's raise)."""
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'mem_available', lambda: 46 * GIB)
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    use = {'aei1-collect-v0006.service': 49 * GIB, 'teacher.service': 8 * GIB}
    monkeypatch.setattr(ledger, 'unit_usage',
                        lambda unit, gpu, command=None, containers=(), cuda_separate=False: use.get(unit))
    now = ledger.time.time()
    with ledger.ledger() as state:
        state['claims']['aei1-collect-v0006.service'] = dict(claim('experiment', 74, 0, now - 3600), gpu=True,
                                                             priority='medium')
        state['claims']['teacher.service'] = claim('experiment', 40, 0, now - 3600)      # reserves 8 (CPU quarter)
    assert not ledger.admissible(12, reserve_gb=15)           # 46 - 12.5 - 8 reserved < 12 + 15: it would preempt
    resize = lambda mode: ledger.resize(type('Args', (), {'unit': 'aei1-collect-v0006', 'mode': mode})())
    assert resize('yield') == 0
    with ledger.ledger() as state:
        held = state['claims']['aei1-collect-v0006.service']
    assert held['budget'] == int(49 * GIB * ledger.YIELD_FACTOR) and held['unyielded_budget'] == 74 * GIB
    assert ledger.admissible(12, reserve_gb=15)               # 46 - 2.45 - 8 reserved >= 27: admitted beside it
    resize('yield')                                           # a second yield never raises it, keeps the original
    with ledger.ledger() as state:
        held = state['claims']['aei1-collect-v0006.service']
        assert held['unyielded_budget'] == 74 * GIB
        held['budget'] = 80 * GIB                             # the guard raised it meanwhile
    resize('restore')
    with ledger.ledger() as state:
        held = state['claims']['aei1-collect-v0006.service']
    assert held['budget'] == 80 * GIB and 'unyielded_budget' not in held
    c = {'budget': 10 * GIB}
    assert ledger.yield_claim(c, 0) == GIB and ledger.restore_claim(c) == 10 * GIB          # at least 1 GiB
    launched_shrunk = {'budget': 51 * GIB}                    # a collection launched during round preparation
    assert ledger.restore_claim(launched_shrunk, 70 * GIB) == 70 * GIB
    ledger.resize(type('Args', (), {'unit': 'aei1-collect-v0006', 'mode': 'restore', 'budget_gb': 90})())
    with ledger.ledger() as state:
        assert state['claims']['aei1-collect-v0006.service']['budget'] == 90 * GIB
    assert ledger.resize(type('Args', (), {'unit': 'gone', 'mode': 'yield'})()) == 1


def test_a_shrunk_launch_is_admitted_at_its_requested_budget_with_its_full_memorymax(monkeypatch, tmp_path):
    """2026-11-25 00:50: a collection requeued at its 51 GB prep share was raised to its family's learned peak (the
    full 192-slot run's 78 GB) and waited 29 GB short beside the round's data step. ``--shrunk`` admits it at the
    requested budget (resize restore raises the claim later); its MemoryMax stays the learned peak it may grow to."""
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'mem_total', lambda: 128 * GIB)
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'reclaimable', lambda: 0)
    monkeypatch.setattr(ledger, 'mem_available', lambda: 60 * GIB)
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False: 0)
    launched = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launched.append(spec) or 0)
    with ledger.ledger() as state:
        state['family_peaks'] = {'aei1-collect-v0001': 71 * GIB}

    def args(unit, shrunk):
        return type('A', (), {'cuda_budget_gb': None, 'budget_gb': 40, 'reserve_gb': 8, 'unit': unit,
                              'priority': 'medium', 'cls': 'experiment', 'wait': 0, 'resumable': True,
                              'host_max_gb': None, 'oom_policy': 'stop', 'workdir': '.', 'env': [], 'stop_seconds': None,
                              'command': ['x'], 'hold_budget': False, 'container': [], 'shrunk': shrunk})()
    ledger.run(args('aei1-collect-v0001', True))
    spec = launched[-1]
    assert spec['budget'] == 40 * GIB and spec['host_max_gb'] == pytest.approx(71 * 1.1, abs=0.01)
    with pytest.raises(SystemExit):                 # without it: raised to 78 GB, which 60 GB available cannot admit
        ledger.run(args('aei1-collect-v0001-1234', False))   # same family
    assert len(launched) == 1


def test_wait_exit_returns_the_units_exit_status_once_it_has_ended(monkeypatch, capsys):
    states = iter(['ActiveState=active\nResult=success\nExecMainStatus=0\n',
                   'ActiveState=activating\nResult=success\nExecMainStatus=0\n',
                   'ActiveState=failed\nResult=exit-code\nExecMainStatus=3\n'])
    monkeypatch.setattr(ledger.subprocess, 'run', lambda *a, **k: type('R', (), {'stdout': next(states)})())
    monkeypatch.setattr(ledger.time, 'sleep', lambda s: None)
    assert ledger.wait_exit('qual-1.service') == 3
    assert ledger.json.loads(capsys.readouterr().out.splitlines()[-1]) == {'unit': 'qual-1.service', 'exit_status': 3}
    monkeypatch.setattr(ledger.subprocess, 'run', lambda *a, **k: type('R', (), {
        'stdout': 'ActiveState=inactive\nResult=signal\nExecMainStatus=0\n'})())
    assert ledger.unit_exit('qual-2.service') == (True, 1), 'a unit stopped by a signal did not finish its job'


def test_wait_exit_refuses_a_resumable_unit():
    args = type('A', (), {'wait_exit': True, 'resumable': None, 'detach': False})()
    with pytest.raises(SystemExit, match='--no-resumable'):
        ledger.run(args)


def test_live_claims_reuse_a_shared_measurement_taken_after_admission_and_measure_newer_claims(monkeypatch):
    now = ledger.time.time()
    measured = []
    monkeypatch.setattr(ledger, 'unit_usage', lambda unit, gpu, command=None, containers=(), cuda_separate=False:
                        measured.append(unit) or 3 * GIB)
    state = {'claims': {'old.service': claim('experiment', 4, 0, now - 600),
                        'new.service': claim('experiment', 4, 0, now - 1),
                        'done.service': claim('experiment', 4, 0, now - 600)}, 'events': []}
    usage = {'time': now - 5, 'gpu': {}, 'units': {'old.service': {'used': 2 * GIB, 'cuda': True},
                                                   'new.service': {'used': None, 'cuda': False},
                                                   'done.service': {'used': None, 'cuda': False}}}
    live = ledger.live_claims(state, {}, usage)
    assert measured == ['new.service']  # admitted after the shared measurement: measured now
    assert live['old.service']['used'] == 2 * GIB and state['claims']['old.service']['gpu'] is True
    assert live['new.service']['used'] == 3 * GIB
    assert 'done.service' not in state['claims'] and state['events'][-1] == {
        'time': state['events'][-1]['time'], 'event': 'released', 'unit': 'done.service'}


def test_shared_usage_measures_once_per_ttl_outside_the_allocator_lock(monkeypatch, tmp_path):
    import fcntl
    import json
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    (tmp_path / 'ledger.json').write_text(json.dumps({'claims': {'a.service': claim('experiment', 4, 0, 1)},
                                                      'events': []}))
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {7: GIB})
    monkeypatch.setattr(ledger, 'unit_cuda', lambda *a, **k: 0)
    calls = []

    def usage(unit, gpu, command=None, containers=(), cuda_separate=False):
        with open(ledger.STATE + '.lock', 'w') as lock:  # the allocator lock is free while measuring
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        calls.append(unit)
        return GIB
    monkeypatch.setattr(ledger, 'unit_usage', usage)
    gpu, first = ledger.shared_usage()
    assert gpu == {7: GIB} and first['units'] == {'a.service': {'used': GIB, 'cuda': False}}
    gpu, second = ledger.shared_usage()
    assert calls == ['a.service'] and gpu == {7: GIB} and second['time'] == first['time']  # reused from the cache
    ledger.shared_usage(force=True)  # the guard measures afresh
    assert calls == ['a.service'] * 2
    monkeypatch.setattr(ledger.time, 'time', lambda: first['time'] + ledger.USAGE_TTL + 1)
    ledger.shared_usage()
    assert len(calls) == 3  # stale cache: measured again
    monkeypatch.setenv('NATLANG_LEDGER_SHARED_USAGE', '0')
    assert ledger.shared_usage() == ({7: GIB}, None)  # opt-out: live_claims measures under the lock


def test_shared_usage_does_not_wait_forever_on_a_stuck_measurement(monkeypatch, tmp_path):
    import fcntl
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    monkeypatch.setattr(ledger, 'USAGE_LOCK_WAIT', 0.3)
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    with open(ledger.STATE + '.usage.lock', 'w') as held:
        fcntl.flock(held, fcntl.LOCK_EX)
        assert ledger.shared_usage()[1]['units'] == {}
        assert ledger.shared_usage(force=True, observer=True)[1]['units'] == {}


def test_run_measures_outside_the_lock_polls_quickly_and_records_its_wait(monkeypatch, tmp_path):
    import fcntl
    from types import SimpleNamespace
    monkeypatch.setattr(ledger, 'STATE', str(tmp_path / 'ledger.json'))
    now = ledger.time.time()
    with ledger.ledger() as state:
        state['claims']['busy.service'] = dict(claim('experiment', 10, 0, now - 7200), command=['x'])
    monkeypatch.setattr(ledger, 'gpu_usage', lambda: {})
    monkeypatch.setattr(ledger, 'unit_cuda', lambda *a, **k: 0)
    monkeypatch.setattr(ledger, 'mem_free', lambda: 100 * GIB)
    monkeypatch.setattr(ledger, 'learned_budget', lambda state, unit, budget: budget)
    available = [4 * GIB]  # 3.5 GiB free after busy's reservation: 2 + 3 GiB does not fit yet
    monkeypatch.setattr(ledger, 'mem_available', lambda: available[0])

    def usage(unit, gpu, command=None, containers=(), cuda_separate=False):
        with open(ledger.STATE + '.lock', 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)  # raises if measured under the allocator lock
        return 8 * GIB
    monkeypatch.setattr(ledger, 'unit_usage', usage)
    launches = []
    monkeypatch.setattr(ledger, 'launch', lambda spec: launches.append(spec['unit']) or 0)
    sleeps = []

    def sleep(seconds):
        sleeps.append(seconds)
        available[0] = 40 * GIB  # room returns
    monkeypatch.setattr(ledger.time, 'sleep', sleep)
    args = SimpleNamespace(unit='check', budget_gb=2, cuda_budget_gb=None, reserve_gb=3, priority='medium',
                           cls='experiment', wait=600, resumable=False, host_max_gb=None, oom_policy='stop',
                           workdir='.', env=[], stop_seconds=None, command=['true'], hold_budget=False, container=[])
    ledger.run(args)
    assert sleeps == [ledger.RUN_POLL_SECONDS] and launches == ['check.service']
    with ledger.ledger() as state:
        admitted = [e for e in state['events'] if e['event'] == 'admitted']
    assert admitted[-1]['waited_s'] >= 0


def test_family_peaks_keep_the_most_recently_updated(monkeypatch):
    monkeypatch.setattr(ledger, 'FAMILY_PEAKS_MAX', 2)
    state = {}
    for unit, peak in (('a.service', GIB), ('b.service', GIB), ('a.service', 2 * GIB), ('c.service', GIB)):
        ledger.record_family_peak(state, unit, peak)
    assert state['family_peaks'] == {'a': 2 * GIB, 'c': GIB}


def test_requeue_preserves_raised_admission_budget_and_original_execution_limits():
    spec={'unit':'owned.service','budget':int(5.5*GIB),'host_max_gb':18,'cuda_budget':None,'reserve':int(7.5*GIB),
          'reserve_explicit':True,'priority':'medium','cls':'collection','command':['same','exact','command'],
          'env':['UNCHANGED=actual'],'resumable':True,'cancel_generation':0}
    claim=ledger.claim_for(spec,now=100);claim['budget']=8*GIB
    state={'claims':{'owned.service':claim},'events':[]}
    assert ledger.requeue_spec(state,'owned.service',now=200)
    entry=state['waiting']['owned.service'];continued=entry['spec']
    assert entry['budget']==continued['budget']==8*GIB
    assert ledger.claim_for(continued)['budget']==8*GIB
    assert continued['host_max_gb']==18 and continued['allocation_budget']==int(5.5*GIB)
    assert continued['command']==spec['command'] and continued['env']==spec['env']
    assert entry['reserve']==int(7.5*GIB) and spec['budget']==int(5.5*GIB)


def test_pressure_overshoot_queues_only_at_measured_floor_and_keeps_original_hard_limit(monkeypatch,tmp_path):
    available,usage=[6*GIB],{'owned.service':7*GIB}
    calls=guard_env(monkeypatch,tmp_path,available,usage)
    monkeypatch.setattr(ledger,'unit_state',lambda _:('active',''))
    spec={'unit':'owned.service','budget':int(5.5*GIB),'host_max_gb':18,'cuda_budget':None,'reserve':int(7.5*GIB),
          'reserve_explicit':True,'priority':'medium','cls':'collection','command':['same'],'resumable':True}
    with ledger.ledger()as state:state['claims']['owned.service']=ledger.claim_for(spec)
    ledger.guard(SimpleNamespace(floor_gb=7.5,overshoot=1.15,interval=0,once=True))
    with ledger.ledger()as state:
        entry=state['waiting']['owned.service']
        assert entry['requeued'] is True and entry['budget']==entry['spec']['budget']==int(7*GIB*1.1)
        assert entry['spec']['host_max_gb']==18 and entry['reserve']==int(7.5*GIB)
        assert not ledger.fits(13*GIB,entry['budget'],entry['reserve'])
    assert calls==[('term','owned.service')]


def test_withdrawn_owner_continuation_does_not_requeue_after_a_late_pressure_snapshot():
    spec={'budget':4*GIB,'priority':'low','cls':'collection','command':['same'],'resumable':True,'cancel_generation':2}
    state={'claims':{'owned.service':ledger.claim_for(spec)},'events':[],'cancel_generations':{'owned.service':3}}
    assert ledger.requeue_spec(state,'owned.service',minimum_budget=8*GIB) is False
    assert not state.get('waiting')


def test_accounting_only_re_adoption_keeps_implicit_execution_allowance_and_hard_limit():
    original={'budget':4*GIB,'host_max_gb':None,'cuda_budget':None,'command':['same'],'env':[]}
    continued=ledger.continuation_spec(original,8*GIB)
    assert continued['budget']==8*GIB and continued['host_max_gb']==4
    assert continued['allocation_budget']==4*GIB
    assert ledger.continuation_spec(continued,12*GIB)['allocation_budget']==4*GIB
    assert original['host_max_gb'] is None and original['budget']==4*GIB


def test_yielded_claim_requeue_keeps_its_deliberately_reduced_admission_envelope():
    original={'budget':16*GIB,'host_max_gb':20,'cuda_budget':None,'command':['same'],'env':[],'priority':'low','cls':'collection','resumable':True}
    claim=ledger.claim_for(original);claim['budget']=8*GIB
    state={'claims':{'owned.service':claim},'events':[]}
    assert ledger.requeue_spec(state,'owned.service')
    continued=state['waiting']['owned.service']['spec']
    assert continued['budget']==8*GIB and continued['host_max_gb']==20 and continued['allocation_budget']==16*GIB


def test_corrected_admission_does_not_expand_actual_launch_caps_or_cuda_allowance(monkeypatch,tmp_path):
    calls=[]
    monkeypatch.setattr(ledger.subprocess,'run',lambda argv,**kw:calls.append(argv)or SimpleNamespace(returncode=0,stdout=''))
    original={'unit':'test-only.service','budget':4*GIB,'cuda_budget':None,'host_max_gb':None,'priority':'low',
              'command':['/usr/bin/true'],'env':[],'workdir':str(tmp_path),'oom_policy':'stop','stop_seconds':10,'containers':[]}
    assert ledger.launch(ledger.continuation_spec(original,8*GIB))==0
    command=calls[-1]
    assert f'MemoryMax={4*GIB}'in command and 'NATLANG_CUDA_MEMORY_GB=4.0'in command
    assert 'NATLANG_CUDA_MEMORY_GB=8.0'not in command


def test_guard_normalizes_an_existing_queued_spec_to_its_admitted_budget(monkeypatch,tmp_path):
    guard_env(monkeypatch,tmp_path,[20*GIB],{})
    launched=[];monkeypatch.setattr(ledger,'launch',lambda spec:launched.append(spec)or 0)
    spec={'unit':'queued.service','budget':4*GIB,'cls':'collection','priority':'low','command':['same'],
          'host_max_gb':18,'resumable':True,'env':[]}
    now=ledger.time.time()
    with ledger.ledger()as state:state['waiting']={'queued.service':{'priority':'low','since':now-1,'requeued':True,'not_before':now-1,'budget':8*GIB,'reserve':8*GIB,'spec':spec}}
    ledger.guard(SimpleNamespace(floor_gb=8,overshoot=1.15,interval=0,once=True))
    assert len(launched)==1 and launched[0]['budget']==8*GIB
    assert launched[0]['host_max_gb']==18 and launched[0]['allocation_budget']==4*GIB
    with ledger.ledger()as state:assert state['claims']['queued.service']['budget']==8*GIB


def test_status_distinguishes_current_shortfall_from_eventual_preemption_capacity(status_machine, monkeypatch, capsys):
    now = ledger.time.time()
    wait = dict(budget=6.5 * GIB, reserve=7.5 * GIB, reserve_explicit=True,
                priority='medium', since=now, seen=now)
    live = {'lower.service': dict(running('experiment', 2, 2, priority='low'),
                                  resumable=True, command=['test'])}
    monkeypatch.setattr(ledger, 'read_snapshot', lambda: {'claims': live, 'waiting': {'next.service': wait}})
    monkeypatch.setattr(ledger, 'shared_usage', lambda **kw: ({}, {}))
    monkeypatch.setattr(ledger, 'headroom', lambda *args: (12.6 * GIB, live))
    # Grace/hold rules may prevent a current stop even when eventual capacity suffices.
    monkeypatch.setattr(ledger, 'preemption_plan', lambda *args, **kw: [])
    ledger.status(SimpleNamespace())
    row = ledger.json.loads(capsys.readouterr().out)['waiting'][0]
    assert 'cannot_fit' not in row
    assert row['would_preempt'] == []
    assert row['fits_now'] is False
    assert (row['budget_gb'], row['reserve_gb'], row['need_gb'], row['shortfall_gb']) == (6.5, 7.5, 14, 1.4)
    monkeypatch.setattr(ledger, 'headroom', lambda *args: (14 * GIB, live))
    ledger.status(SimpleNamespace())
    row = ledger.json.loads(capsys.readouterr().out)['waiting'][0]
    assert row['fits_now'] is True and row['shortfall_gb'] == 0


@pytest.mark.parametrize('active', ['active', 'activating', 'reloading', 'deactivating'])
def test_resource_claim_survives_all_resource_bearing_states(monkeypatch, active):
    monkeypatch.delenv('NATLANG_LEDGER_COUNT_DEACTIVATING', raising=False)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: (active, '/owned'))
    monkeypatch.setattr(ledger, 'cgroup_usage', lambda root, gpu: 2 * GIB)
    monkeypatch.setattr(ledger, 'unit_containers', lambda *a, **k: ())
    monkeypatch.setattr(ledger, 'container_cgroups', lambda names: [])
    state = {'claims': {'stopping.service': dict(claim('collection', 2, 0, 0),
                                               priority='low', resumable=True)}, 'events': []}
    live = ledger.live_claims(state, {})
    assert live['stopping.service']['used'] == 2 * GIB
    assert not state['events']
    head = {'priority': 'medium', 'budget': 8 * GIB, 'reserve': 7 * GIB}
    entry = {'priority': 'low', 'budget': GIB, 'reserve': 7 * GIB, 'resumable': True}
    assert not ledger.head_blocked(live, 14 * GIB, head)
    assert ledger.may_backfill(live, 14 * GIB, 'teacher.service', head, entry) is None
    # After the cgroup has finished, release is valid and still records provenance.
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('inactive', ''))
    assert ledger.live_claims(state, {}) == {}
    assert state['events'][-1]['event'] == 'released'


def test_deactivating_cuda_and_legacy_optout(monkeypatch):
    import io
    import builtins
    monkeypatch.delenv('NATLANG_LEDGER_COUNT_DEACTIVATING', raising=False)
    monkeypatch.setattr(ledger, 'unit_state', lambda unit: ('deactivating', '/owned'))
    monkeypatch.setattr(ledger, 'unit_containers', lambda *a, **k: ())
    monkeypatch.setattr(ledger, 'container_cgroups', lambda names: [])
    monkeypatch.setattr(builtins, 'open', lambda path, *a, **k: io.StringIO('321\n'))
    assert ledger.unit_cuda('stopping.service', {321: GIB}) == GIB
    monkeypatch.setenv('NATLANG_LEDGER_COUNT_DEACTIVATING', '0')
    assert ledger.unit_cuda('stopping.service', {321: GIB}) == 0
    assert ledger.unit_usage('stopping.service', {}) is None
    assert ledger.resource_bearing_state('active')
    assert not ledger.resource_bearing_state('failed')


def test_launch_io_idle_sets_idle_io_and_nice19_even_at_medium_priority(monkeypatch, tmp_path):
    captured = []

    class Done:
        returncode = 0

    def fake_run(cmd, *a, **k):
        captured.append(cmd)
        return Done()

    monkeypatch.setattr(ledger.subprocess, 'run', fake_run)
    monkeypatch.setattr(ledger, 'checkpoint_writes', lambda: [])
    spec = {
        'unit': 'natlang-drive-tier-run.service',
        'budget': 1 * GIB,
        'host_max_gb': None,
        'cls': 'service',
        'cuda_budget': None,
        'oom_policy': 'stop',
        'workdir': str(tmp_path),
        'env': [],
        'stop_seconds': 30.0,
        'command': ['/usr/bin/true'],
        'priority': 'medium',
        'resumable': False,
        'hold_budget': False,
        'io_idle': True,
        'containers': [],
    }
    assert ledger.launch(spec) == 0
    launch_cmd = next(c for c in captured if c and c[0] == 'systemd-run')
    assert 'IOSchedulingClass=idle' in launch_cmd
    assert 'Nice=19' in launch_cmd
    assert 'IOSchedulingClass=best-effort' not in launch_cmd
