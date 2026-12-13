"""Targeted CPU unit tests for eval_fewshot_program_compile.py fixes:
  1. Raised context/turn defaults (131072 / 128) and CLI overrides.
  2. Exact prompt/completion token extraction from results.jsonl (direct file path, directory path, and .zst compacted)
     including model_response.usage, model_response.{prompt,completion}_tokens, and model_response.rl_sampling.
  3. --train-samples (default 4) wired into live train episode collection and receipt config.
  4. Fail-closed checkpoint SHA-256 identity and SGLang adapter slot/rank attestation (plus /v1/neuralese/info wiring).
"""
from __future__ import annotations

import json
import sys
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/neuralese_data'))
sys.path.insert(0, str(ROOT / 'training/neuralese'))

import eval_fewshot_program_compile as efpc  # noqa: E402
from natlang_neuralese.rl import episode_files  # noqa: E402
from natlang_neuralese.serve.http import make_handler  # noqa: E402


def _task_row(tid: str, family: str, *, split_group: str | None = None) -> dict:
    return {
        'id': tid,
        'family': family,
        'split': 'train',
        'curriculum': {'split_group': split_group or tid},
    }


# --------------------------------------------------------------------------- 1. Context/turn & train-samples defaults


def test_context_turn_and_train_samples_defaults_and_overrides():
    assert efpc.DEFAULT_CONTEXT_TOKENS == 131072
    assert efpc.DEFAULT_MAX_TURNS == 128
    assert efpc.DEFAULT_TRAIN_SAMPLES == 4

    parsed = efpc.build_parser().parse_args(['--spec', 's.json', '--endpoint', 'http://127.0.0.1:8460', '--out', 'o'])
    assert parsed.context_tokens == 131072
    assert parsed.max_turns == 128
    assert parsed.train_samples == 4

    overridden = efpc.build_parser().parse_args([
        '--spec', 's.json', '--endpoint', 'http://127.0.0.1:8460', '--out', 'o',
        '--context-tokens', '65536', '--max-turns', '64', '--train-samples', '6',
    ])
    assert overridden.context_tokens == 65536
    assert overridden.max_turns == 64
    assert overridden.train_samples == 6


# --------------------------------------------------------------------------- 2. Token extraction (file, dir, .zst, model_response)


def test_turn_token_counts_supports_model_response_usage_direct_and_sampling():
    # OpenAI/native model_response.usage
    assert efpc._turn_token_counts({
        'model_response': {'usage': {'prompt_tokens': 4100, 'completion_tokens': 320}},
    }) == (4100, 320)

    # Native ts-host collector format: direct fields on model_response
    assert efpc._turn_token_counts({
        'model_response': {'prompt_tokens': 6392, 'completion_tokens': 425, 'calls': [], 'text': 'ok'},
    }) == (6392, 425)

    # Fallback to model_response.rl_sampling when usage/counts are absent
    assert efpc._turn_token_counts({
        'model_response': {
            'rl_sampling': {
                'prompt': [
                    {'kind': 'tokens', 'token_ids': [1, 2, 3, 4]},
                    {'kind': 'native_state', 'token_count': 6},
                ],
                'samples': [{'token_id': 9}, {'token_id': 10}, {'token_id': 11}],
            }
        }
    }) == (10, 3)

    # Legacy usage / response.usage still work
    assert efpc._turn_token_counts({'usage': {'prompt_tokens': 100, 'completion_tokens': 25}}) == (100, 25)
    assert efpc._turn_token_counts({'response': {'usage': {'prompt_tokens': 200, 'completion_tokens': 40}}}) == (200, 40)


def test_extract_episode_metrics_direct_results_jsonl_dir_and_zst(tmp_path: Path):
    # Case 0: entry['output'] points directly to .../results.jsonl (exact task_rollouts.prepare contract)
    case0_dir = tmp_path / 'row-000' / 'sample-00'
    case0_dir.mkdir(parents=True)
    case0_results = case0_dir / 'results.jsonl'
    case0_rec = {
        'id': 't-0',
        'trajectory': [
            {'model_response': {'usage': {'prompt_tokens': 1200, 'completion_tokens': 150}}},
            {'model_response': {'prompt_tokens': 1800, 'completion_tokens': 200}},
        ],
    }
    case0_results.write_text(json.dumps(case0_rec) + '\n', encoding='utf-8')

    # Case 1: entry['output'] points to results.jsonl, but the file was compacted to results.jsonl.zst
    case1_dir = tmp_path / 'row-001' / 'sample-00'
    case1_dir.mkdir(parents=True)
    case1_results = case1_dir / 'results.jsonl'
    case1_rec = {
        'id': 't-1',
        'trajectory': [
            {'model_response': {'usage': {'prompt_tokens': 2500, 'completion_tokens': 300}}},
            {'model_response': {'usage': {'prompt_tokens': 3100, 'completion_tokens': 400}}},
        ],
    }
    case1_results.write_text(json.dumps(case1_rec) + '\n', encoding='utf-8')
    episode_files.compress_file(case1_results)
    assert not case1_results.exists()
    assert case1_results.with_name('results.jsonl.zst').is_file()

    # Case 2: entry['output'] points to a sample directory containing results.jsonl
    case2_dir = tmp_path / 'row-002' / 'sample-00'
    case2_dir.mkdir(parents=True)
    (case2_dir / 'results.jsonl').write_text(
        json.dumps({'id': 't-2', 'trajectory': [{'model_response': {'prompt_tokens': 900, 'completion_tokens': 75}}]}) + '\n',
        encoding='utf-8',
    )

    queue_entries = [
        {'group': 0, 'sample': 0, 'key': 'k0', 'root_seed': 10, 'output': str(case0_results)},
        {'group': 1, 'sample': 0, 'key': 'k1', 'root_seed': 11, 'output': str(case1_results)},
        {'group': 2, 'sample': 0, 'key': 'k2', 'root_seed': 12, 'output': str(case2_dir)},
    ]
    rewards = [
        {'group': 0, 'sample': 0, 'task_id': 't-0', 'family': 'f', 'outcome': 'passed', 'reward': 1.0},
        {'group': 1, 'sample': 0, 'task_id': 't-1', 'family': 'f', 'outcome': 'passed', 'reward': 1.0},
        {'group': 2, 'sample': 0, 'task_id': 't-2', 'family': 'f', 'outcome': 'failed', 'reward': 0.0},
    ]
    finishes = {
        'k0': {'event': 'finish', 'key': 'k0', 'status': 'ok', 'elapsed_seconds': 5.0},
        'k1': {'event': 'finish', 'key': 'k1', 'status': 'ok', 'elapsed_seconds': 6.0},
        'k2': {'event': 'finish', 'key': 'k2', 'status': 'ok', 'elapsed_seconds': 4.0},
    }

    episodes = efpc.extract_episode_metrics(tmp_path, rewards=rewards, queue_entries=queue_entries, finishes=finishes)
    assert [ep['prompt_tokens'] for ep in episodes] == [3000, 5600, 900]
    assert [ep['completion_tokens'] for ep in episodes] == [350, 700, 75]
    assert [ep['call_count'] for ep in episodes] == [2, 2, 1]

    agg = efpc.aggregate_episode_metrics(episodes)
    assert agg['total_prompt_tokens'] == 9500
    assert agg['total_completion_tokens'] == 1125


# --------------------------------------------------------------------------- 3. --train-samples wiring


def test_train_samples_passed_to_live_train_collector(tmp_path: Path, monkeypatch):
    import program_tune

    captured: list[dict] = []

    def fake_live_runner(cases, collect_dir, *, samples, match_seeds_from=None):
        captured.append({'cases': len(cases), 'samples': samples, 'dir': collect_dir, 'match': match_seeds_from})
        return {'dir': str(collect_dir), 'episodes': []}

    monkeypatch.setattr(
        program_tune,
        'sampled_episodes',
        lambda _dir: [
            (f'tr-{i}#0', f'tr-{i}', 1.0, [{'messages': [{'role': 'user', 'content': 'hi'}]}])
            for i in range(4)
        ],
    )

    spec = efpc.ProgramSpec(
        program_id='hard_prog',
        family='fam_hard',
        train_cases=[_task_row(f'tr-{i}', 'fam_hard') for i in range(4)],
        held_cases=[_task_row('hd-0', 'fam_hard')],
    )

    # Default train_samples == 4
    eps = efpc.load_train_episodes_for_program(
        spec, work_dir=tmp_path / 'w1', live_runner=fake_live_runner, min_episodes=3, max_episodes=10
    )
    assert len(eps) == 4
    assert captured[-1]['samples'] == 4

    # Explicit train_samples == 6
    efpc.load_train_episodes_for_program(
        spec, work_dir=tmp_path / 'w2', live_runner=fake_live_runner, min_episodes=3, max_episodes=10, train_samples=6
    )
    assert captured[-1]['samples'] == 6

    with pytest.raises(ValueError, match='train_samples must be >= 1'):
        efpc.load_train_episodes_for_program(
            spec, work_dir=tmp_path / 'w3', live_runner=fake_live_runner, min_episodes=3, max_episodes=10, train_samples=0
        )


def test_run_benchmark_forwards_train_samples_and_records_config(tmp_path: Path, monkeypatch):
    import program_tune

    ckpt = tmp_path / 'ckpt.pt'
    ckpt.write_bytes(b'checkpoint-bytes')
    ckpt_sha = efpc.sha256_file_hex(ckpt)

    seen_train_samples: list[int] = []
    monkeypatch.setattr(program_tune, 'sampled_episodes', lambda _dir: [])

    def fake_attest(endpoint, **_):
        return {
            'endpoint': endpoint,
            'checkpoint_sha256': ckpt_sha,
            'serving_engine': 'sglang',
            'sglang_adapter_slots': 8,
            'sglang_adapter_rank': 32,
            'capabilities': ['chat', 'native.adapters'],
            'native_state_enabled': True,
            'compile_site_url': None,
        }

    def fake_runner(cases, run_dir: Path, **kwargs):
        run_dir.mkdir(parents=True, exist_ok=True)
        if kwargs['arm'] == 'train_collect':
            seen_train_samples.append(kwargs['samples'])
        eps = [{
            'task_id': r['id'], 'family': r['family'], 'sample': 0, 'key': f'{r["id"]}#0',
            'root_seed': 1, 'outcome': 'passed', 'reward': 1.0, 'passed': True, 'ran': True,
            'scored': True, 'infra_lost': False, 'timed_out': False, 'call_count': 1,
            'prompt_tokens': 500, 'completion_tokens': 50, 'elapsed_seconds': 1.0,
        } for r in cases]
        return {'dir': str(run_dir), 'episodes': eps, 'summary': efpc.aggregate_episode_metrics(eps)}

    spec = efpc.ProgramSpec(
        program_id='prog_a',
        family='fam_a',
        train_cases=[_task_row(f'tr-{i}', 'fam_a') for i in range(3)],
        held_cases=[_task_row('hd-0', 'fam_a')],
    )
    cross = [_task_row('cr-0', 'fam_other')]

    receipt = efpc.run_benchmark(
        programs=[spec],
        cross_cases=cross,
        endpoint='http://mock:18530',
        out_dir=tmp_path / 'out',
        compile_mode='tune',
        checkpoint=ckpt,
        samples=1,
        train_samples=5,
        actor_attester=fake_attest,
        case_runner=fake_runner,
    )
    assert seen_train_samples == [5]
    assert receipt['config']['train_samples'] == 5
    assert receipt['config']['context_tokens'] == 131072
    assert receipt['config']['max_turns'] == 128
    assert receipt['actor_attestation']['checkpoint_verified'] is True
    assert receipt['actor_attestation']['sglang_adapters_verified'] is True


# --------------------------------------------------------------------------- 4. Checkpoint SHA & SGLang adapter attestation


def test_verify_actor_fails_closed_on_checkpoint_sha_mismatch(tmp_path: Path):
    ckpt = tmp_path / 'checkpoint.pt'
    ckpt.write_bytes(b'real-checkpoint-data')
    real_sha = efpc.sha256_file_hex(ckpt)
    wrong_sha = '0' * 64

    actor_mismatch = {
        'endpoint': 'http://127.0.0.1:18530',
        'checkpoint_sha256': wrong_sha,
        'serving_engine': 'sglang',
        'sglang_adapter_slots': 8,
        'sglang_adapter_rank': 32,
    }
    with pytest.raises(ValueError, match='checkpoint SHA-256 mismatch'):
        efpc.verify_actor_for_compile(actor_mismatch, checkpoint=ckpt, compile_mode='tune', rank=8)

    # Also fails fast inside run_benchmark BEFORE executing a single rollout
    called = []
    spec = efpc.ProgramSpec(
        program_id='p', family='fp',
        train_cases=[_task_row('tr-0', 'fp')], held_cases=[_task_row('hd-0', 'fp')],
    )
    with pytest.raises(ValueError, match='checkpoint SHA-256 mismatch'):
        efpc.run_benchmark(
            programs=[spec],
            cross_cases=[_task_row('cr-0', 'fo')],
            endpoint='http://127.0.0.1:18530',
            out_dir=tmp_path / 'out',
            compile_mode='tune',
            checkpoint=ckpt,
            actor_attester=lambda _ep, **_: actor_mismatch,
            case_runner=lambda *a, **kw: called.append(1),
        )
    assert called == [], 'must fail before running any baseline rollout'

    # Matching SHA passes
    actor_ok = {**actor_mismatch, 'checkpoint_sha256': real_sha}
    res = efpc.verify_actor_for_compile(actor_ok, checkpoint=ckpt, compile_mode='tune', rank=8)
    assert res['checkpoint_verified'] is True
    assert res['checkpoint_sha256'] == real_sha


def test_verify_actor_fails_closed_on_sglang_adapter_slots_and_rank(tmp_path: Path):
    ckpt = tmp_path / 'checkpoint.pt'
    ckpt.write_bytes(b'weights')
    sha = efpc.sha256_file_hex(ckpt)

    # Required fused rank math
    assert efpc.required_sglang_adapter_rank(8, target_classes='attention') == 24
    assert efpc.required_sglang_adapter_rank(8, target_classes='all') == 24
    assert efpc.required_sglang_adapter_rank(8, target_classes='mlp') == 16
    assert efpc.required_sglang_adapter_rank(8, target_classes='conv-projection') == 8
    assert efpc.required_sglang_adapter_rank(8, parameterization='soft-only') == 0

    base_sglang = {'endpoint': 'http://127.0.0.1:18530', 'checkpoint_sha256': sha, 'serving_engine': 'sglang'}

    # Missing or zero adapter slots -> fail fast
    with pytest.raises(ValueError, match='sglang_adapter_slots=0'):
        efpc.verify_actor_for_compile(
            {**base_sglang, 'sglang_adapter_slots': 0, 'sglang_adapter_rank': 32},
            checkpoint=ckpt, compile_mode='tune', rank=8,
        )
    with pytest.raises(ValueError, match='sglang_adapter_slots=None'):
        efpc.verify_actor_for_compile(
            {**base_sglang, 'sglang_adapter_slots': None, 'sglang_adapter_rank': None},
            checkpoint=ckpt, compile_mode='tune', rank=8,
        )

    # Insufficient fused rank (rank=8 attention needs 3*8=24; actor has 16) -> fail fast
    with pytest.raises(ValueError, match='below required fused slot rank 24'):
        efpc.verify_actor_for_compile(
            {**base_sglang, 'sglang_adapter_slots': 8, 'sglang_adapter_rank': 16},
            checkpoint=ckpt, compile_mode='tune', rank=8, target_classes='attention',
        )

    # Sufficient slots & rank (24 or 32) -> passes
    ok = efpc.verify_actor_for_compile(
        {**base_sglang, 'sglang_adapter_slots': 8, 'sglang_adapter_rank': 32},
        checkpoint=ckpt, compile_mode='tune', rank=8, target_classes='attention',
    )
    assert ok['sglang_adapters_verified'] is True
    assert ok['sglang_adapter_slots'] == 8
    assert ok['sglang_adapter_rank'] == 32
    assert ok['required_sglang_adapter_rank'] == 24

    # soft-only does not attach LoRA adapters -> passes even with 0 SGLang adapter slots
    soft_ok = efpc.verify_actor_for_compile(
        {**base_sglang, 'sglang_adapter_slots': 0, 'sglang_adapter_rank': 0},
        checkpoint=ckpt, compile_mode='tune', rank=8, parameterization='soft-only',
    )
    assert soft_ok['checkpoint_verified'] is True
    assert soft_ok['sglang_adapters_verified'] is False

    # Pure Python native server (not SGLang) does not require SGLang slots
    native_ok = efpc.verify_actor_for_compile(
        {'endpoint': 'http://127.0.0.1:8460', 'checkpoint_sha256': sha, 'serving_engine': None},
        checkpoint=ckpt, compile_mode='tune', rank=8,
    )
    assert native_ok['checkpoint_verified'] is True


def test_http_info_and_attest_actor_report_sglang_adapter_capacity(tmp_path: Path):
    ckpt = tmp_path / 'checkpoint.pt'
    ckpt.write_bytes(b'live-weights')
    sha = efpc.sha256_file_hex(ckpt)

    fake_engine = SimpleNamespace(
        dialect='lfm3',
        width=2048,
        native_dtype='bfloat16',
        store=SimpleNamespace(directory=None),
        max_block=256,
        context=131072,
        model_name='natlang-rl',
        model_config={'architecture': 'lfm3', 'tokenizer_fingerprint': 'tok-fp'},
        checkpoint_sha256=sha,
        embedding_weight_sha256='e' * 64,
        role_tokens=SimpleNamespace(ids=[1, 2, 3, 4]),
        native_identity={'architecture': 'lfm3', 'checkpoint_sha256': sha},
        prompt_rendering='full',
        serving_config={'identity_sha256': 's' * 64},
        sglang_url='http://127.0.0.1:19530',
        sglang_adapter_slots=8,
        sglang_adapter_rank=32,
        rl_policy_binding={
            'checkpoint_sha256': sha,
            'serving_engine': {'engine': 'sglang', 'adapter_slots': 8, 'adapter_rank': 32},
        },
        backbone=SimpleNamespace(embedding_weight=SimpleNamespace(dtype='bfloat16')),
    )

    server = ThreadingHTTPServer(('127.0.0.1', 0), make_handler(fake_engine))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        port = server.server_address[1]
        base = f'http://127.0.0.1:{port}'
        with urllib.request.urlopen(f'{base}/v1/neuralese/info', timeout=5) as resp:
            raw_info = json.loads(resp.read().decode('utf-8'))
        assert raw_info['sglang_adapter_slots'] == 8
        assert raw_info['sglang_adapter_rank'] == 32
        assert raw_info['rl_policy_binding']['serving_engine']['adapter_slots'] == 8
        assert raw_info['rl_policy_binding']['serving_engine']['adapter_rank'] == 32

        attested = efpc.attest_actor(base, checkpoint=ckpt, compile_mode='tune', rank=8)
        assert attested['checkpoint_sha256'] == sha
        assert attested['serving_engine'] == 'sglang'
        assert attested['sglang_adapter_slots'] == 8
        assert attested['sglang_adapter_rank'] == 32

        # Asking for rank=16 (fused 48 > 32) fails closed directly in attest_actor
        with pytest.raises(ValueError, match='below required fused slot rank 48'):
            efpc.attest_actor(base, checkpoint=ckpt, compile_mode='tune', rank=16)
    finally:
        server.shutdown()
        server.server_close()


def test_upload_release_to_actor_uploads_soft_state_parent_and_artifact_closure(tmp_path, monkeypatch):
    """upload_release_to_actor uploads soft-state lineage parents and referenced optimizer/adapter .nnt artifacts
    strictly in topological order before dependent optimized soft states."""
    import natlang_neuralese.model.native_artifact as na
    import natlang_neuralese.model.state_block as sb
    import natlang_neuralese.serve.store as st

    art_dir = tmp_path / 'artifacts'
    state_dir = tmp_path / 'states'
    art_dir.mkdir()
    state_dir.mkdir()

    base_art = 'nnt1_baseartifactaaaaaaa'
    step_art = 'nnt1_stepartifactbbbbbbb'
    final_art = 'nnt1_finalartifactcccccc'
    init_state = 'nzs1_initstateaaaaaaaaaa'
    opt_state = 'nzs1_optstatebbbbbbbbbbb'

    for ident in (base_art, step_art, final_art):
        (art_dir / f'{ident}.nnt').write_bytes(ident.encode())
    for ident in (init_state, opt_state):
        (state_dir / f'{ident}.nzs').write_bytes(ident.encode())

    (tmp_path / 'result.json').write_text(json.dumps({
        'artifacts': [{'artifact': final_art}],
        'softStates': [{'binding': 'program', 'kind': 'instructions', 'state': opt_state}],
        'softStateFiles': {opt_state: f'states/{opt_state}.nzs'},
    }), encoding='utf-8')

    art_deps = {
        base_art: [],
        step_art: [],
        final_art: [base_art],
    }
    state_deps = {
        init_state: [],
        opt_state: [step_art, init_state],
    }

    monkeypatch.setattr(na, 'decode_native_tensor_artifact', lambda raw: (SimpleNamespace(id=raw.decode(), source_artifact_id=None), raw.decode()))
    monkeypatch.setattr(na, 'native_tensor_dependencies', lambda decoded: art_deps[decoded.id])
    monkeypatch.setattr(st, 'decode_native_state', lambda raw: (SimpleNamespace(id=raw.decode()), raw.decode()))
    monkeypatch.setattr(sb, 'native_state_dependencies', lambda block: state_deps[block.id])

    calls: list[str] = []
    res = efpc.upload_release_to_actor(
        'http://actor.test:18530',
        tmp_path,
        put_bytes=lambda url, _raw: calls.append(url) or {'ok': True},
    )
    assert res['uploaded_artifacts'] == [base_art, final_art, step_art]
    assert res['uploaded_states'] == [init_state, opt_state]
    # Every dependency must appear before its dependent in the HTTP PUT order.
    idx = {url.rsplit('/', 1)[-1]: i for i, url in enumerate(calls)}
    assert idx[base_art] < idx[final_art]
    assert idx[step_art] < idx[opt_state]
    assert idx[init_state] < idx[opt_state]


def test_sglang_release_for_compile_releases_and_restores_even_on_error() -> None:
    """SGLang memory-saver release/resume must retract, release, resume, reload weights, and continue."""
    calls: list[tuple[str, str, dict | None]] = []

    def fake_http(url: str, *, method: str = 'GET', payload=None, timeout: float = 60.0):
        calls.append((method, url, payload))
        if url.endswith('/get_model_info'):
            assert method == 'GET'
            return {'model_path': '/tmp/exported-hf'}
        assert method == 'POST'
        if url.endswith('/update_weights_from_disk'):
            return {'success': True}
        return {'status': 'ok'}

    # Normal execution with weights+kv_cache+cuda_graph
    with efpc._sglang_release_for_compile('http://127.0.0.1:19530', 'kv_cache,weights,cuda_graph', http_json=fake_http) as info:
        assert info['released'] is True
        assert info['model_path'] == '/tmp/exported-hf'
        assert [(m, u.rsplit('/', 1)[-1]) for m, u, _ in calls] == [
            ('GET', 'get_model_info'), ('POST', 'pause_generation'), ('POST', 'release_memory_occupation'),
        ]
    assert [(m, u.rsplit('/', 1)[-1]) for m, u, _ in calls] == [
        ('GET', 'get_model_info'), ('POST', 'pause_generation'), ('POST', 'release_memory_occupation'),
        ('POST', 'resume_memory_occupation'), ('POST', 'update_weights_from_disk'), ('POST', 'continue_generation'),
    ]

    # Error inside compile body still restores & continues generation!
    calls.clear()
    with pytest.raises(RuntimeError, match='boom'):
        with efpc._sglang_release_for_compile('http://127.0.0.1:19530', 'kv_cache', http_json=fake_http):
            raise RuntimeError('boom')
    assert [(m, u.rsplit('/', 1)[-1]) for m, u, _ in calls] == [
        ('POST', 'pause_generation'), ('POST', 'release_memory_occupation'),
        ('POST', 'resume_memory_occupation'), ('POST', 'continue_generation'),
    ]

    # Disabled when sglang_url is None
    calls.clear()
    with efpc._sglang_release_for_compile(None, 'kv_cache', http_json=fake_http) as info:
        assert info['released'] is False
    assert calls == []


