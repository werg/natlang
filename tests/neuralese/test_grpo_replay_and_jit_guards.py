"""CPU unit tests for GRPO active-token loss accounting, operator replay stratification, and bounded PerCallNeuralHKBCompiler LRU/header caching."""
from __future__ import annotations

import json
import pickle
import sys
import threading
import urllib.request
from pathlib import Path

import numpy as np
import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / 'scripts/neuralese_data'))
sys.path.insert(0, str(REPO_ROOT / 'training/neuralese'))
sys.path.insert(0, str(REPO_ROOT / 'tests/neuralese'))

import grpo  # noqa: E402


def _make_chain(task: str, *, active_tokens: int, masked_tokens: int = 0,
                operator: str | None = None, row_operator: str | None = None,
                active_weight: float = 1.0) -> dict:
    total = active_tokens + masked_tokens
    row: dict = {'kind': 'consumer', 'sample': np.arange(total, dtype=np.int32)}
    if masked_tokens > 0 or active_weight != 1.0:
        w = np.concatenate([
            np.zeros(masked_tokens, dtype=np.float32),
            np.full(active_tokens, active_weight, dtype=np.float32),
        ])
        row['weight'] = w
    if row_operator is not None:
        row['operator'] = row_operator
    chain: dict = {
        'ids': np.arange(8 + total, dtype=np.int32),
        'segs': [(8, total, row)],
        'imports': [],
        'sources': {},
        'task': task,
        'round': 0,
    }
    if operator is not None:
        chain['operator'] = operator
    return chain


def test_active_token_loss_denom_excludes_zero_weight_masked_tokens_and_opt_out_restores_legacy(tmp_path):
    """Zero-weight masked tokens must not inflate episode_units or --loss-norm token denominators."""
    student_chain = _make_chain('student-task', active_tokens=100, masked_tokens=0)
    replay_chain = _make_chain('compact-value:case-0', active_tokens=50, masked_tokens=500, row_operator='compact-value')

    assert grpo.chain_active_tokens([student_chain]) == (100, 0)
    assert grpo.chain_active_tokens([replay_chain]) == (50, 500)
    assert grpo.episode_loss_tokens([replay_chain], include_masked=False) == (50, 500)
    assert grpo.episode_loss_tokens([replay_chain], include_masked=True) == (550, 500)

    pkl_path = tmp_path / 'replay.pkl'
    pkl_path.write_bytes(pickle.dumps({'chains': [replay_chain]}))
    corpus = grpo.ReplayCorpus(f'ops={pkl_path},weight=0.05,units=1', set(), 42, log=lambda r: None)

    # Default (include_masked=False): student (100) + replay active (50) = 150 total token units
    episode_units: dict = {}
    episode_advantage: dict = {}
    chains: list = []
    stu_toks, stu_masked = grpo.episode_loss_tokens([student_chain], include_masked=False)
    assert (stu_toks, stu_masked) == (100, 0)
    episode_units[0] = [stu_toks, 1, 0]
    episode_advantage[0] = 1.0
    chains.append(dict(student_chain, episode=0, role='student'))

    replay_rec = grpo.accumulate_replay_step(
        [corpus], 0, episode_units, episode_advantage, chains,
        max_sequence_tokens=4096, include_masked=False,
    )
    assert episode_units[1][0] == 50, 'replay episode_units must count only 50 active tokens, not 550 raw'
    assert replay_rec['ops']['loss_tokens'] == 50
    assert replay_rec['ops']['masked_zero_tokens'] == 500
    assert replay_rec['ops']['by_operator']['compact-value'] == {
        'chains': 1, 'active_tokens': 50, 'masked_zero_tokens': 500,
    }

    step_loss_tokens, step_masked = grpo.episode_loss_tokens(chains, include_masked=False)
    assert (step_loss_tokens, step_masked) == (150, 500)
    scales_active = grpo.loss_scales(episode_units, 'token', 'call')
    assert scales_active[0][0] == pytest.approx(1.0 / 150.0)
    assert scales_active[1][0] == pytest.approx(1.0 / 150.0)

    # Opt-out (--include-masked-in-loss-denom / include_masked=True) restores legacy raw denominator (100 + 550 = 650)
    episode_units_legacy: dict = {0: [100, 1, 0]}
    episode_adv_legacy: dict = {0: 1.0}
    chains_legacy: list = [dict(student_chain, episode=0, role='student')]
    replay_rec_legacy = grpo.accumulate_replay_step(
        [corpus], 0, episode_units_legacy, episode_adv_legacy, chains_legacy,
        max_sequence_tokens=4096, include_masked=True,
    )
    assert episode_units_legacy[1][0] == 550
    assert replay_rec_legacy['ops']['loss_tokens'] == 550
    assert replay_rec_legacy['ops']['masked_zero_tokens'] == 500
    step_loss_legacy, step_masked_legacy = grpo.episode_loss_tokens(chains_legacy, include_masked=True)
    assert (step_loss_legacy, step_masked_legacy) == (650, 500)
    scales_legacy = grpo.loss_scales(episode_units_legacy, 'token', 'call')
    assert scales_legacy[0][0] == pytest.approx(1.0 / 650.0)

    # CLI flag default False, opt-out True
    parser = grpo.build_parser()
    default_ns = parser.parse_args(['train', '--work', str(tmp_path / 'w'), '--checkpoint', str(tmp_path / 'c')])
    assert default_ns.include_masked_in_loss_denom is False
    optout_ns = parser.parse_args([
        'train', '--work', str(tmp_path / 'w'), '--checkpoint', str(tmp_path / 'c'),
        '--include-masked-in-loss-denom',
    ])
    assert optout_ns.include_masked_in_loss_denom is True


def test_replay_corpus_operator_stratification_balances_extract_and_logs_by_operator(tmp_path):
    """Stratified ReplayCorpus prevents minority operator (`extract`) starvation and logs per-operator active tokens."""
    chains = []
    # Imbalanced corpus: 20 compact-value (row tag), 15 compact-params (chain tag), 2 extract (task prefix)
    for i in range(20):
        chains.append(_make_chain(f'cv-case-{i}', active_tokens=20, masked_tokens=10, row_operator='compact-value'))
    for i in range(15):
        chains.append(_make_chain(f'cp-case-{i}', active_tokens=15, masked_tokens=5, operator='compact-params'))
    for i in range(2):
        chains.append(_make_chain(f'extract:case-{i}', active_tokens=30, masked_tokens=20))

    path = tmp_path / 'operators.pkl'
    path.write_bytes(pickle.dumps({'chains': chains}))

    startup_logs = []
    corpus = grpo.ReplayCorpus(f'ops={path},weight=0.05,units=6', set(), 123, log=startup_logs.append)
    assert corpus.stratify == 'operator'
    assert len(startup_logs) == 1
    assert startup_logs[0]['event'] == 'replay corpus'
    assert startup_logs[0]['stratify'] == 'operator'
    assert startup_logs[0]['by_operator'] == {
        'compact-params': {'units': 15, 'chains': 15, 'active_tokens': 225, 'masked_zero_tokens': 75},
        'compact-value': {'units': 20, 'chains': 20, 'active_tokens': 400, 'masked_zero_tokens': 200},
        'extract': {'units': 2, 'chains': 2, 'active_tokens': 60, 'masked_zero_tokens': 40},
    }

    # Every step draws balanced 2 units per operator bucket so extract is never starved
    for step in range(4):
        taken = corpus.take(step)
        assert len(taken) == 6
        ops = [grpo._unit_operator(k, u) for k, u in taken]
        assert ops.count('compact-params') == 2
        assert ops.count('compact-value') == 2
        assert ops.count('extract') == 2

    # Deterministic & resumable without saved state
    resumed = grpo.ReplayCorpus(f'ops={path},weight=0.05,units=6', set(), 123, log=lambda r: None)
    assert [k for k, _ in corpus.take(3)] == [k for k, _ in resumed.take(3)]

    # Step telemetry records exact per-operator active token mass & chain counts
    ep_units: dict = {}
    ep_adv: dict = {}
    step_chains: list = []
    rec = grpo.accumulate_replay_step(
        [corpus], 0, ep_units, ep_adv, step_chains, max_sequence_tokens=4096, include_masked=False,
    )
    assert rec['ops']['by_operator'] == {
        'compact-params': {'chains': 2, 'active_tokens': 30, 'masked_zero_tokens': 10},
        'compact-value': {'chains': 2, 'active_tokens': 40, 'masked_zero_tokens': 20},
        'extract': {'chains': 2, 'active_tokens': 60, 'masked_zero_tokens': 40},
    }
    assert rec['ops']['loss_tokens'] == 130
    assert rec['ops']['masked_zero_tokens'] == 70

    # stratify=none opts out cleanly; invalid stratify fails fast
    unstrat = grpo.ReplayCorpus(f'ops={path},weight=0.05,units=6,stratify=none', set(), 123, log=lambda r: None)
    assert unstrat.stratify == 'none'
    with pytest.raises(SystemExit):
        grpo.ReplayCorpus(f'ops={path},stratify=invalid', set(), 123, log=lambda r: None)


def test_per_call_hkb_header_state_cache_lru_eviction_and_health_stats(tmp_path, monkeypatch):
    """PerCallNeuralHKBCompiler reuses static header prefill across queries, evicts LRU + cleans releaseDir, and exposes cacheStats on /health."""
    from test_native_serving_adapters import engine_fixture
    import natlang_neuralese.compiler.per_call_hkb as per_call_mod
    from natlang_neuralese.compiler.compiled_site import (
        CompiledSiteConfig, CompiledSiteHead, create_compiler_adapter, init_header_state, state_layout,
    )
    from natlang_neuralese.compiler.per_call_hkb import PerCallCompileRequest, PerCallNeuralHKBCompiler
    from natlang_neuralese.compiler.t3_server import CompiledSiteService, make_http_server
    from natlang_neuralese.model.native_adapters import target_parameters

    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    header = 'You are inside this call: solve(x: string): string\n\nInstructions:\nSolve x.'
    messages = [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': header}]
    init_id = init_header_state(engine, messages, [], header)
    init_block = engine.store.get_native_state(init_id).block
    targets = tuple(sorted(target_parameters(engine.shared_model)))
    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(init_block)), targets=targets, rank=2, num_slots=4,
        value_dim=16, key_dim=8, num_heads=2, adapter_inner_rank=1,
    )
    head = CompiledSiteHead(cfg)
    adapter = create_compiler_adapter(engine, targets, 2)

    init_calls = []
    real_init_header_state = per_call_mod.init_header_state

    def _counting_init_header_state(*args, **kwargs):
        init_calls.append(args[3])
        return real_init_header_state(*args, **kwargs)

    monkeypatch.setattr(per_call_mod, 'init_header_state', _counting_init_header_state)

    compiler = PerCallNeuralHKBCompiler(
        engine, head, adapter_id=adapter, release_root=tmp_path / 'releases',
        max_cache_entries=2, max_header_cache_entries=8, cleanup_evicted_releases=True,
    )

    def _req(query_text: str) -> PerCallCompileRequest:
        return PerCallCompileRequest(
            site_id='math::solve',
            header=header,
            messages=messages,
            tools=[],
            compiler_sha='c' * 64,
            policy_sha='p' * 64,
            query_text=query_text,
        )

    # (a) Two distinct queries to the same static site reuse cached init_header_state!
    r1 = compiler.compile_call(_req('Solve\nArgs: x="alpha"'))
    r2 = compiler.compile_call(_req('Solve\nArgs: x="beta"'))
    assert len(init_calls) == 1, f'expected 1 static header prefill across 2 queries, got {len(init_calls)}'
    assert r1['cacheKey'] != r2['cacheKey']
    assert Path(r1['releaseDir']).is_dir() and Path(r2['releaseDir']).is_dir()

    stats_after_2 = compiler.cache_stats()
    assert stats_after_2['header_cache_misses'] == 1
    assert stats_after_2['header_cache_hits'] == 1
    assert stats_after_2['cache_misses'] == 2
    assert stats_after_2['cache_hits'] == 0
    assert stats_after_2['cache_evictions'] == 0
    assert stats_after_2['active_cache_entries'] == 2
    assert stats_after_2['mean_cold_compile_ms'] >= 0.0

    # Touch r1 so r1 becomes MRU and r2 becomes LRU
    r1_hit = compiler.compile_call(_req('Solve\nArgs: x="alpha"'))
    assert r1_hit['cacheKey'] == r1['cacheKey']
    assert len(init_calls) == 1
    assert compiler.cache_stats()['cache_hits'] == 1

    # (b) Third distinct query exceeds max_cache_entries=2 -> evicts LRU (r2) AND deletes r2's releaseDir on disk!
    r3 = compiler.compile_call(_req('Solve\nArgs: x="gamma"'))
    assert len(init_calls) == 1, 'third query on same site still reuses static header prefill'
    assert r2['cacheKey'] not in compiler._cache
    assert r1['cacheKey'] in compiler._cache
    assert r3['cacheKey'] in compiler._cache
    assert not Path(r2['releaseDir']).exists(), 'evicted releaseDir must be removed from disk'
    assert Path(r1['releaseDir']).is_dir()
    assert Path(r3['releaseDir']).is_dir()

    stats_after_3 = compiler.cache_stats()
    assert stats_after_3['cache_evictions'] == 1
    assert stats_after_3['active_cache_entries'] == 2
    assert stats_after_3['header_cache_hits'] == 2
    assert stats_after_3['header_cache_misses'] == 1

    # (c) /health and /v1/natlang/compile-site/health expose cacheStats
    service = CompiledSiteService(compiler, compiler_sha='c' * 64, policy_sha='p' * 64)
    server = make_http_server(service, host='127.0.0.1', port=0)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        for path_url in ('/health', '/v1/natlang/compile-site/health'):
            with urllib.request.urlopen(f'http://127.0.0.1:{port}{path_url}', timeout=5) as resp:
                health = json.loads(resp.read().decode('utf-8'))
            assert health['ok'] is True
            cs = health['cacheStats']
            assert cs == compiler.cache_stats()
            for required_key in (
                'cache_hits', 'cache_misses', 'cache_evictions',
                'header_cache_hits', 'header_cache_misses',
                'mean_cold_compile_ms', 'active_cache_entries',
            ):
                assert required_key in cs
    finally:
        server.shutdown()
        server.server_close()
        service.close()

    # Unbounded opt-out (max_cache_entries=0) retains all entries and releaseDirs without eviction
    unbounded = PerCallNeuralHKBCompiler(
        engine, head, adapter_id=adapter, release_root=tmp_path / 'releases_unbounded',
        max_cache_entries=0,
    )
    u_results = [unbounded.compile_call(_req(f'q-{i}')) for i in range(4)]
    assert unbounded.cache_stats()['cache_evictions'] == 0
    assert unbounded.cache_stats()['active_cache_entries'] == 4
    assert all(Path(r['releaseDir']).is_dir() for r in u_results)
