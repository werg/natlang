from __future__ import annotations

import json
from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / 'training' / 'neuralese'), str(REPO_ROOT / 'scripts' / 'neuralese_data'), str(REPO_ROOT / 'scripts')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from evolve_adaptation_pipeline import build_evolve_adaptation_artifacts
from natlang_neuralese.compiler.hkb_bridge import ScopedExperienceKB
from tinker_segmented_distill import extract_segments_from_trajectory


def test_evolve_adaptation_pipeline_end_to_end(tmp_path: Path):
    run_dir = tmp_path / 'run-01'
    conv = run_dir / 'converted'
    kb_dir = run_dir / 'domain' / '.natlang' / 'kb'
    conv.mkdir(parents=True)
    kb_dir.mkdir(parents=True)

    excl = tmp_path / 'exclusions.json'
    excl.write_text(json.dumps({'excludedIds': ['held_task_99', 'held_grp_99']}), encoding='utf-8')

    # 1. OPSD twins (1 clean train + 1 held-out that must be dropped)
    twins = [
        {
            'schema': 'natlang.opsd-evolve-twin/1',
            'task_id': 'task_001',
            'source_group': 'grp_001',
            'domain': 'software-engineering',
            'split': 'train',
            'failed_attempt_id': 'task_001:a0',
            'verified_retry_attempt_id': 'task_001:a1',
            'answers_withheld': True,
            'diagnostic_facts': [
                {'kind': 'attempt_feedback', 'text': 'Verifier failed: missing --no-cache flag; expected_answer leaked check'},
                {'kind': 'decisive', 'text': 'Use nginx -t before reload'},
            ],
            'student_turns': [
                {
                    'turn_index': 0,
                    'verified': False,
                    'prompt': [{'role': 'system', 'content': 'sys'}, {'role': 'user', 'content': 'fix nginx'}],
                    'target': {'role': 'assistant', 'content': 'wrong'},
                    'prompt_token_ids': [1, 2, 3],
                    'completion_token_ids': [4, 5],
                }
            ],
            'verified_retry_turns': [
                {
                    'turn_index': 0,
                    'verified': True,
                    'prompt': [{'role': 'system', 'content': 'sys'}, {'role': 'user', 'content': 'fix nginx'}],
                    'target': {'role': 'assistant', 'content': 'fixed', 'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {'name': 'bash', 'arguments': '{"command":"nginx -t"}'}}]},
                    'prompt_token_ids': [1, 2, 3, 6],
                    'completion_token_ids': [7, 8],
                }
            ],
        },
        {
            'schema': 'natlang.opsd-evolve-twin/1',
            'task_id': 'held_task_99',
            'source_group': 'grp_ok',
            'domain': 'software-engineering',
            'split': 'train',
            'failed_attempt_id': 'held_task_99:a0',
            'answers_withheld': True,
            'diagnostic_facts': [{'kind': 'attempt_feedback', 'text': 'held failure'}],
            'student_turns': [{'turn_index': 0, 'verified': False, 'prompt_token_ids': [1], 'completion_token_ids': [2]}],
            'verified_retry_turns': [],
        },
    ]
    (conv / 'opsd_twins.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in twins), encoding='utf-8')

    # 2. KB curation + live store.json (1 good positive-lift, 1 bad negative-lift skipped, 1 held-out skipped)
    (conv / 'kb_curation_rows.jsonl').write_text(
        json.dumps({
            'schema': 'natlang.hkb-curation-row/1',
            'domain': 'software-engineering',
            'action': 'ADD',
            'scope': 'pkg:net-nginx',
            'record_id': 'kb_good1',
            'text': 'Always run nginx -t after editing worker_rlimit_nofile.',
            'task_ids': ['task_001'],
            'source_groups': ['grp_001'],
            'uses': 3,
            'observed_lift': 0.8,
            'reason': 'verified lift',
        }) + '\n',
        encoding='utf-8',
    )
    (kb_dir / 'store.json').write_text(
        json.dumps({
            'schema': 'natlang.project-kb/1',
            'updatedAt': '2026-12-17T12:00:00Z',
            'entries': [
                {
                    'recordId': 'kb_good1',
                    'scope': 'pkg:net-nginx',
                    'kind': 'repair',
                    'text': 'Always run nginx -t after editing worker_rlimit_nofile.',
                    'taskIds': ['task_001'],
                    'sourceGroups': ['grp_001'],
                    'weight': 1.0,
                    'uses': 3,
                    'observedLift': 0.8,
                },
                {
                    'recordId': 'kb_bad1',
                    'scope': 'pkg:net-nginx',
                    'kind': 'repair',
                    'text': 'Harmful noise that always fails.',
                    'taskIds': ['task_002'],
                    'sourceGroups': ['grp_002'],
                    'weight': 1.0,
                    'uses': 3,
                    'observedLift': -0.5,
                },
                {
                    'recordId': 'kb_held1',
                    'scope': 'pkg:net-nginx',
                    'kind': 'repair',
                    'text': 'Heldout contaminated entry.',
                    'taskIds': ['other'],
                    'sourceGroups': ['held_grp_99'],
                    'weight': 1.0,
                    'uses': 2,
                    'observedLift': 0.9,
                },
            ],
            'history': [],
        }),
        encoding='utf-8',
    )

    # 3. Adaptation meta rows
    adapt = [
        {'split': 'train', 'task_id': 'task_001', 'source_group': 'grp_001', 'method': 'kb', 'admitted': True, 'pass_lift': 1, 'after_cost_tokens': 2000},
        {'split': 'train', 'task_id': 'task_002', 'source_group': 'grp_002', 'method': 'prompt_refactor', 'admitted': False, 'pass_lift': 0, 'after_cost_tokens': 5000},
    ]
    (conv / 'adaptation_meta_rows.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in adapt), encoding='utf-8')

    out_dir = tmp_path / 'out'
    sync_dom = tmp_path / 'sync-domain'
    summary = build_evolve_adaptation_artifacts(
        run_dirs=[run_dir],
        out_dir=out_dir,
        exclusion_paths=[excl],
        sync_priors_to=[sync_dom],
        test_trigram_encoder=True,
    )

    c = summary['counts']
    assert c['opsd_failed_exact_calls'] == 1
    assert c['opsd_verified_retry_exact_calls'] == 1
    assert c['opsd_repair_episodes'] == 1
    assert c['hkb_overlay_entries'] == 1
    assert c['hkb_skipped_negative_lift'] == 1
    assert c['librarian_sft_rows'] == 1
    assert c['adaptation_meta_rows_used'] == 2
    assert c['dropped_excluded'] >= 2

    # Check OPSD exact-ID invariants + redaction + native opsd_privileged._twin_rows() compatibility
    from natlang_neuralese.rl.opsd_privileged import _twin_rows

    calls = list(_twin_rows(out_dir / 'opsd_privileged_calls.jsonl'))
    assert [r['verified'] for r in calls] == [False, True]
    assert calls[0]['schema'] == 'natlang.opsd-call-twin/1'
    assert calls[0]['prompt_ids'] == [1, 2, 3]
    assert calls[0]['completion_ids'] == [4, 5]
    assert isinstance(calls[0]['validation'], bool)
    assert '[redacted]' in calls[0]['facts'][0]

    # Check Librarian rollout parses cleanly into tinker_segmented_distill segments!
    assert c['librarian_rollouts'] == 1
    lib_ep = json.loads((out_dir / 'librarian_rollouts.jsonl').read_text().splitlines()[0])
    lib_segs = extract_segments_from_trajectory(lib_ep, min_val_score=0.5)
    assert len(lib_segs) == 1
    assert '"action": "ADD"' in lib_segs[0].teacher_action['content']

    # Check OPSD repair rollout parses cleanly into tinker_segmented_distill segments!
    ep = json.loads((out_dir / 'opsd_repair_segments.jsonl').read_text().splitlines()[0])
    segs = extract_segments_from_trajectory(ep, min_val_score=0.5)
    assert len(segs) == 1
    assert 'Non-answer diagnostic feedback' in segs[0].history_messages[1]['content']

    # Check HKB SQLite overlay actually contains the positive-lift lesson and excludes negative-lift / held-out!
    from natlang_neuralese.compiler.hkb_bridge import HeldAdmission
    from natlang_neuralese.compiler.kb_overlay import default_deterministic_text_encoder

    enc = default_deterministic_text_encoder(key_dim=128, value_dim=256)
    q_key, _, _ = enc('nginx -t worker_rlimit_nofile')
    kb = ScopedExperienceKB(
        out_dir / 'hkb_overlay.sqlite',
        admission=HeldAdmission(known=frozenset({'task_001'}), excluded=frozenset({'held_task_99'})),
        readonly=True,
    )
    try:
        hits, _stats = kb.retrieve(q_key, scopes=['pkg:net-nginx'], threshold=0.0, top_k=8)
        assert [h.record_id for h in hits] == ['kb_good1']
    finally:
        kb.close()

    # Check adaptation-priors synced cleanly
    priors = json.loads((sync_dom / '.natlang' / 'adaptation-priors.json').read_text())
    assert priors['methods']['kb']['admissionRate'] == 1.0
    assert priors['methods']['prompt_refactor']['admissionRate'] == 0.0
    assert 'kb: 1/1 admitted' in priors['summary']


def test_evolve_adaptation_pipeline_drops_unverified_retry_turns_fail_closed(tmp_path: Path):
    run_dir = tmp_path / 'run_bad_retry'
    run_dir.mkdir()
    twin = {
        'schema': 'natlang.opsd-evolve-twin/1',
        'task_id': 'task_v',
        'source_group': 'sg_v',
        'domain': 'software-engineering',
        'split': 'train',
        'failed_attempt_id': 'att_f',
        'verified_retry_attempt_id': 'att_r',
        'answers_withheld': True,
        'diagnostic_facts': [{'kind': 'attempt_feedback', 'text': 'exit 1'}],
        'student_turns': [
            {'turn_index': 0, 'verified': False, 'prompt': [], 'target': {}, 'prompt_token_ids': [1, 2], 'completion_token_ids': [3]},
            {'turn_index': 1, 'verified': True, 'prompt': [], 'target': {}, 'prompt_token_ids': [1, 2], 'completion_token_ids': [4]},
        ],
        'verified_retry_turns': [
            # Mislabelled verified=False inside verified_retry_turns MUST be dropped fail-closed!
            {'turn_index': 0, 'verified': False, 'prompt': [], 'target': {}, 'prompt_token_ids': [5, 6], 'completion_token_ids': [7]},
            {'turn_index': 1, 'verified': True, 'prompt': [], 'target': {}, 'prompt_token_ids': [5, 6], 'completion_token_ids': [8]},
        ],
    }
    (run_dir / 'evolve-opsd-twins.jsonl').write_text(json.dumps(twin) + '\n', encoding='utf-8')
    out_dir = tmp_path / 'out'
    summary = build_evolve_adaptation_artifacts(run_dirs=[run_dir], out_dir=out_dir)
    assert summary['counts']['opsd_failed_exact_calls'] == 1
    assert summary['counts']['opsd_verified_retry_exact_calls'] == 1
    rows = [json.loads(l) for l in (out_dir / 'opsd_privileged_calls.jsonl').read_text().splitlines() if l.strip()]
    assert [(r['turn_index'], r['verified'], r['completion_ids']) for r in rows] == [
        (0, False, [3]),
        (1, True, [8]),
    ]


def test_live_default_selects_real_neural_pplx_writer_not_trigram(tmp_path: Path, monkeypatch):
    """Default live HKB writer MUST use real neural PPLXBlockEncoder / warmstart weights (never trigram)."""
    import types
    import torch
    import evolve_adaptation_pipeline as eap
    from natlang_neuralese.compiler import hkb_dependency

    # Verify real local cache discovery finds the pinned pplx-embed-v2-late-0.6b snapshot if cached
    cached = eap.discover_cached_pplx_revision()
    if cached is not None:
        assert len(cached) >= 12

    # Mock PPLXBlockEncoder to verify live default wiring end-to-end without spending 1.2GB RAM in unit test
    class _FakeBlock:
        def __init__(self, text: str):
            seed = sum(ord(ch) for ch in text) % 97
            g = torch.Generator().manual_seed(seed)
            self.keys = torch.randn((3, 128), generator=g, dtype=torch.float32)
            self.values = torch.randn((3, 256), generator=g, dtype=torch.float32)

    class _FakePPLX(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.projection = torch.nn.Linear(64, 128)

        def encode_blocks(self, texts, mode):
            assert mode == 'full'
            return [_FakeBlock(t) for t in texts]

        @classmethod
        def from_pretrained(cls, **kwargs):
            return cls()

    fake_mod = types.ModuleType('hindsight_kb.integrations.pplx')
    fake_mod.PPLXBlockEncoder = _FakePPLX
    monkeypatch.setattr(hkb_dependency, 'require', lambda: None)
    monkeypatch.setitem(sys.modules, 'hindsight_kb', types.ModuleType('hindsight_kb'))
    monkeypatch.setitem(sys.modules, 'hindsight_kb.integrations', types.ModuleType('hindsight_kb.integrations'))
    monkeypatch.setitem(sys.modules, 'hindsight_kb.integrations.pplx', fake_mod)

    encode_fn, wid, meta = eap.resolve_hkb_writer(pplx_revision='8fc2de24534aa3610d85fa59c463313a5f096455', encoder_device='cpu')
    assert wid == 'pplx-embed-v2-late-0.6b:8fc2de24534a'
    assert meta['backend'] == 'pplx-block-encoder'
    assert 'trigram' not in wid

    k, mu, ls = encode_fn('Always validate nginx config with nginx -t before reload.')
    assert tuple(k.shape) == (128,)
    assert tuple(mu.shape) == (256,)
    assert tuple(ls.shape) == (256,)
    assert abs(float(k.norm().item()) - 1.0) < 1e-4
    assert torch.isfinite(mu).all() and torch.isfinite(ls).all()

    # Build a full overlay using the real neural writer path (no test_trigram_encoder flag!)
    run_dir = tmp_path / 'run-neural'
    kb_dir = run_dir / 'domain' / '.natlang' / 'kb'
    kb_dir.mkdir(parents=True)
    (kb_dir / 'store.json').write_text(
        json.dumps({
            'schema': 'natlang.project-kb/1',
            'updatedAt': '2026-12-20T00:00:00Z',
            'entries': [{
                'recordId': 'kb_neural_1',
                'scope': 'pkg:net-http-tls',
                'kind': 'repair',
                'text': 'Always validate nginx config with nginx -t before reload.',
                'taskIds': ['t_neural_1'],
                'sourceGroups': ['grp_neural_1'],
                'weight': 1.0,
                'uses': 2,
                'observedLift': 0.7,
            }],
            'history': [],
        }),
        encoding='utf-8',
    )
    out_dir = tmp_path / 'out-neural'
    summary = build_evolve_adaptation_artifacts(
        run_dirs=[run_dir],
        out_dir=out_dir,
        pplx_revision='8fc2de24534aa3610d85fa59c463313a5f096455',
        encoder_device='cpu',
    )
    assert summary['hkb_writer_identity'] == 'pplx-embed-v2-late-0.6b:8fc2de24534a'
    assert summary['hkb_encoder']['backend'] == 'pplx-block-encoder'
    assert summary['counts']['hkb_overlay_entries'] == 1


def test_restored_split_straddle_guard_and_view_extract(tmp_path: Path):
    """Verify restored audit_neuralese_recurrence.py, splits.py, and view_extract.py work end-to-end."""
    import subprocess
    from neuralese_data import splits, view_extract

    # 1. splits.close + check_closed prevents split-group straddling
    recs = [
        {'id': 'r1', 'split': 'train', 'split_groups': ['grp_shared'], 'family': 'view_json'},
        {'id': 'r2', 'split': 'test', 'split_groups': ['grp_shared'], 'family': 'view_json'},
        {'id': 'r3', 'split': 'train', 'split_groups': ['grp_other'], 'family': 'view_json'},
    ]
    report = splits.close(recs)
    assert splits.check_closed(recs) == []
    assert recs[0]['split'] == 'test' and recs[1]['split'] == 'test'
    assert recs[2]['split'] == 'train'
    assert report['moved']['train->test'] == 1

    # 2. audit_neuralese_recurrence catches producer/consumer straddling train vs test
    rows = [
        {
            'id': 'prod_1',
            'split': 'train',
            'source_groups': ['g1'],
            'messages': [],
            'target': {'$write': {'name': 'blk_alpha'}},
        },
        {
            'id': 'cons_1',
            'split': 'test',
            'source_groups': ['g2'],
            'messages': [{'role': 'user', 'content': {'type': 'read', 'name': 'blk_alpha'}}],
            'target': {},
        },
    ]
    inp = tmp_path / 'pairs.jsonl'
    out = tmp_path / 'audit.json'
    inp.write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
    proc = subprocess.run(
        [sys.executable, str(REPO_ROOT / 'scripts' / 'audit_neuralese_recurrence.py'), str(inp), '--out', str(out)],
        capture_output=True,
        text=True,
        check=True,
    )
    audit = json.loads(out.read_text(encoding='utf-8'))
    assert audit['structurally_closed'] is False
    assert len(audit['failures']['cross_split_edges']) == 1
    assert audit['failures']['cross_split_edges'][0]['name'] == 'blk_alpha'

    # 3. view_extract deterministic JSON & HTML extraction
    walked = dict(view_extract.walk({'services': [{'name': 'api', 'port': 8080}]}))
    assert walked['$.services[0].port'] == 8080
    html = view_extract.HtmlDoc('<div id="main"><span class="port">8080</span></div>')
    assert [n.text() for n in html.select('#main .port')] == ['8080']


def test_domain_filter_and_skip_opsd_calls_prevent_hkb_bloat(tmp_path: Path):
    """Per-domain HKB refresh must filter OPSD twins by domain and remove stale opsd_privileged_calls.jsonl."""
    run_dir = tmp_path / 'run-multi'
    conv = run_dir / 'converted'
    conv.mkdir(parents=True)
    twins = [
        {
            'task_id': 't_swe',
            'source_group': 'g_swe',
            'domain': 'software-engineering',
            'split': 'train',
            'answers_withheld': True,
            'failed_attempt_id': 'f_swe',
            'verified_retry_attempt_id': 'r_swe',
            'diagnostic_facts': [{'kind': 'attempt_feedback', 'text': 'missing header'}],
            'student_turns': [{'turn_index': 0, 'verified': False, 'prompt_token_ids': [1], 'completion_token_ids': [2]}],
            'verified_retry_turns': [{'turn_index': 0, 'verified': True, 'prompt': [{'role': 'user', 'content': 'fix'}], 'target': {'text': 'done'}, 'prompt_token_ids': [1], 'completion_token_ids': [3]}],
        },
        {
            'task_id': 't_ko',
            'source_group': 'g_ko',
            'domain': 'knowledge-operations',
            'split': 'train',
            'answers_withheld': True,
            'failed_attempt_id': 'f_ko',
            'verified_retry_attempt_id': 'r_ko',
            'diagnostic_facts': [{'kind': 'attempt_feedback', 'text': 'bad invoice total'}],
            'student_turns': [{'turn_index': 0, 'verified': False, 'prompt_token_ids': [4], 'completion_token_ids': [5]}],
            'verified_retry_turns': [{'turn_index': 0, 'verified': True, 'prompt': [{'role': 'user', 'content': 'reconcile'}], 'target': {'text': 'ok'}, 'prompt_token_ids': [4], 'completion_token_ids': [6]}],
        },
    ]
    (conv / 'opsd_twins.jsonl').write_text(''.join(json.dumps(t) + '\n' for t in twins), encoding='utf-8')
    out_dir = tmp_path / 'out-ko'
    out_dir.mkdir()
    stale = out_dir / 'opsd_privileged_calls.jsonl'
    stale.write_text('{"stale": true}\n', encoding='utf-8')

    summary = build_evolve_adaptation_artifacts(
        run_dirs=[run_dir],
        out_dir=out_dir,
        test_trigram_encoder=True,
        domain_filter='knowledge-operations',
        write_opsd_calls=False,
    )
    assert not stale.exists()
    assert summary['counts']['opsd_failed_exact_calls'] == 0
    assert summary['counts']['opsd_verified_retry_exact_calls'] == 0
    assert summary['counts']['opsd_repair_episodes'] == 1
    repairs = [json.loads(l) for l in (out_dir / 'opsd_repair_segments.jsonl').read_text().splitlines() if l.strip()]
    assert [r['task_id'] for r in repairs] == ['t_ko']


def test_gzipped_converted_jsonl_streams_are_read_by_pipeline_and_sleep_compiler(tmp_path: Path):
    """Both evolve_adaptation_pipeline and sleep_compiler must consume gzipped converted/*.jsonl.gz streams."""
    import gzip
    import sleep_compiler as sc

    run_dir = tmp_path / 'run-gz'
    conv = run_dir / 'converted'
    conv.mkdir(parents=True)
    twin = {
        'task_id': 't_ko_gz',
        'source_group': 'g_ko_gz',
        'domain': 'knowledge-operations',
        'split': 'train',
        'answers_withheld': True,
        'failed_attempt_id': 'f_ko_gz',
        'verified_retry_attempt_id': 'r_ko_gz',
        'diagnostic_facts': [{'kind': 'attempt_feedback', 'text': 'mismatch'}],
        'student_turns': [{'turn_index': 0, 'verified': False, 'prompt_token_ids': [1], 'completion_token_ids': [2]}],
        'verified_retry_turns': [{'turn_index': 0, 'verified': True, 'prompt': [{'role': 'user', 'content': 'fix'}], 'target': {'text': 'ok'}, 'prompt_token_ids': [1], 'completion_token_ids': [3]}],
    }
    rollout = {
        'episode_id': 'ep_ko_gz_1',
        'task_id': 't_ko_gz',
        'source_group': 'g_ko_gz',
        'domain': 'knowledge-operations',
        'split': 'train',
        'passed': True,
        'answers_withheld': True,
        'mounted_packages': ['ops-invoicing'],
        'turns': [{'prompt': [{'role': 'user', 'content': 'reconcile'}], 'target': {'text': 'done'}}],
    }
    with gzip.open(conv / 'opsd_twins.jsonl.gz', 'wt', encoding='utf-8') as fh:
        fh.write(json.dumps(twin) + '\n')
    with gzip.open(conv / 'executor_rollouts.jsonl.gz', 'wt', encoding='utf-8') as fh:
        fh.write(json.dumps(rollout) + '\n')

    out_dir = tmp_path / 'out-gz'
    summary = build_evolve_adaptation_artifacts(
        run_dirs=[run_dir],
        out_dir=out_dir,
        test_trigram_encoder=True,
        domain_filter='knowledge-operations',
        write_opsd_calls=False,
    )
    assert summary['counts']['opsd_repair_episodes'] == 1

    by_pkg, unmatched, dropped = sc._collect_verified_episodes_by_package(
        run_dirs=[run_dir],
        valid_packages={'ops-invoicing'},
        excluded=set(),
    )
    assert dropped == 0
    assert unmatched == {}
    assert len(by_pkg['ops-invoicing']) >= 1
    assert any(ep['task_id'] == 't_ko_gz' for ep in by_pkg['ops-invoicing'])


def test_priors_only_mode_computes_per_domain_family_and_causal_kb_without_heavy_artifacts(tmp_path: Path):
    run_dir = tmp_path / 'run_priors'
    (run_dir / 'exports').mkdir(parents=True)
    (run_dir / 'exports' / 'adaptation_episodes.jsonl').write_text(
        '\n'.join([
            json.dumps({'split': 'train', 'taskId': 't1', 'sourceGroup': 'g1', 'domain': 'data-analytics', 'taskFamily': 'sql_agg', 'method': 'kb', 'admitted': True, 'beforePassed': False, 'afterPassed': True, 'afterCostTokens': 2000}),
            json.dumps({'split': 'train', 'taskId': 't2', 'sourceGroup': 'g2', 'domain': 'data-analytics', 'taskFamily': 'sql_agg', 'method': 'prompt_refactor', 'admitted': False, 'beforePassed': False, 'afterPassed': False, 'afterCostTokens': 4000}),
        ]) + '\n',
        encoding='utf-8',
    )
    (run_dir / 'exports' / 'causal_note_outcomes.jsonl').write_text(
        json.dumps({'taskId': 't1', 'sourceGroup': 'g1', 'noteId': 'n1', 'domain': 'data-analytics', 'label': 'helped', 'deltaScore': 1.0}) + '\n',
        encoding='utf-8',
    )
    out_dir = tmp_path / 'out_priors'
    sync_dom = tmp_path / 'data-analytics'
    summary = build_evolve_adaptation_artifacts(
        run_dirs=[run_dir],
        out_dir=out_dir,
        sync_priors_to=[sync_dom],
        priors_only=True,
    )
    assert not (out_dir / 'opsd_privileged_calls.jsonl').exists()
    assert not (out_dir / 'hkb_overlay.sqlite').exists()
    assert summary['counts']['adaptation_meta_rows_used'] == 2
    priors = json.loads((sync_dom / '.natlang' / 'adaptation-priors.json').read_text())
    assert priors['domain'] == 'data-analytics'
    assert priors['methods']['kb']['liftPer1kTokens'] > 0
    assert priors['byTaskFamily']['sql_agg']['kb']['admissionRate'] == 1.0
    assert priors['causalKb']['helped'] == 1


