"""Durable cross-session verified-support & versioned domain-rule persistence across
`ScopedExperienceKB` (`hkb_bridge.py`), `CompiledSiteService` (`t3_server.py`), and
co-hosted `serve/http.py` with frozen model & writer weights.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import urllib.error
import urllib.request

import pytest
import torch

from natlang_neuralese.compiler import hkb_dependency

try:
    hkb_dependency.require()
except ModuleNotFoundError as error:  # pragma: no cover - declared dependency
    pytest.skip(str(error), allow_module_level=True)

from natlang_neuralese.compiler.compiled_site import (  # noqa: E402
    CompiledSiteConfig,
    CompiledSiteHead,
    create_learned_compiler_basis,
    init_header_state,
    state_layout,
)
from natlang_neuralese.compiler.hkb_bridge import (  # noqa: E402
    ExperienceEntry,
    HeldAdmission,
    ScopedExperienceKB,
)
from natlang_neuralese.compiler.live_kb_writer import LiveExperienceWriter, _engine_embedding_weight  # noqa: E402
from natlang_neuralese.compiler.t3_server import CompiledSiteService, make_http_server  # noqa: E402
from natlang_neuralese.model.native_adapters import target_parameters  # noqa: E402
from natlang_neuralese.rl import held_eval  # noqa: E402
from natlang_neuralese.serve.http import serve as serve_http  # noqa: E402
from test_t3_full_loop import _tiny_lfm3_engine  # noqa: E402


ROWS = [
    {'id': 'held-x', 'curriculum': {'split_group': 'g-held'}},
    {'id': 'held-sib', 'curriculum': {'split_group': 'g-held'}},
    {'id': 'src-sib', 'source_groups': ['s-held']},
    {'id': 't1', 'source_groups': ['s-train-1']},
    {'id': 't2', 'source_groups': ['s-train-2']},
    {'id': 't3', 'source_groups': ['s-train-3']},
]


@pytest.fixture
def held_manifest(tmp_path: Path, monkeypatch) -> Path:
    pool = tmp_path / 'pool.jsonl'
    pool.write_text(''.join(json.dumps(row) + '\n' for row in ROWS))
    cases = tmp_path / 'cases.jsonl'
    cases.write_text(json.dumps({'id': 'held-x', 'source_groups': ['s-held']}) + '\n')
    manifest = tmp_path / 'manifest.json'
    manifest.write_text(json.dumps({
        'tasks': [{'id': 'held-x'}],
        'excluded_split_groups': ['g-held'],
        'pool': {'path': str(pool), 'sha256': held_eval._sha256(pool)},
        'cases': {'path': 'cases.jsonl'},
    }))
    monkeypatch.setattr(held_eval, 'held_manifests', lambda **_: [])
    return manifest


def _http_json(url: str, *, method: str = 'GET', body: dict | None = None):
    headers = {}
    data = None
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode('utf-8'))


def test_scoped_kb_persists_verified_support_rules_and_guards_across_restart(held_manifest, tmp_path):
    """ScopedExperienceKB persists verified support & versioned rules across reload/restart,
    enforces HeldAdmission (task + source_group), rejects failed_negative, and isolates model_identity."""
    admission = HeldAdmission.from_rows(ROWS, held_manifest)
    assert 's-held' in admission.excluded_source_groups
    kb_path = tmp_path / 'scoped.sqlite'
    k1 = torch.tensor([1.0, 0.0, 0.0, 0.0], dtype=torch.float32)
    k_rule = torch.tensor([0.0, 1.0, 0.0, 0.0], dtype=torch.float32)

    with ScopedExperienceKB(kb_path, admission=admission, key_dim=4, value_dim=8) as kb:
        # 1) Held task & held source_group are refused fail-closed
        with pytest.raises(ValueError, match='held'):
            kb.upsert_rule_or_support(ExperienceEntry(
                record_id='bad-held', scope='fn:triage', key=k1, value=torch.ones(8),
                text='leaked held', task_ids=('held-sib',),
                site_id='triage', model_identity='model-A',
                evidence_source='oracle_verified', verification_outcome='passed',
            ))
        with pytest.raises(ValueError, match='source_group'):
            kb.upsert_rule_or_support(ExperienceEntry(
                record_id='bad-sg', scope='fn:triage', key=k1, value=torch.ones(8),
                text='leaked source group', task_ids=(),
                site_id='triage', model_identity='model-A',
                evidence_source='human_correction', verification_outcome='passed',
                source_group='s-held',
            ))

        # 2) Model-identity mismatch is refused on write
        with pytest.raises(ValueError, match='model_identity'):
            kb.upsert_rule_or_support(
                ExperienceEntry(
                    record_id='bad-mid', scope='fn:triage', key=k1, value=torch.ones(8),
                    text='wrong model', task_ids=('t1',),
                    site_id='triage', model_identity='model-B',
                    evidence_source='oracle_verified', verification_outcome='passed',
                ),
                expected_model_identity='model-A',
            )

        # 3) failed_negative is never admitted as positive support
        neg_res = kb.upsert_rule_or_support(ExperienceEntry(
            record_id='neg-1', scope='fn:triage', key=k1, value=torch.ones(8),
            text='wrong answer', task_ids=('t1',),
            site_id='triage', model_identity='model-A',
            evidence_source='oracle_verified', verification_outcome='failed_negative',
        ))
        assert neg_res['admitted'] is False
        assert neg_res['reason'] == 'failed_negative'
        assert len(kb) == 0

        # 4) Verified support + another model's verified support admitted with strict provenance
        res_a = kb.upsert_rule_or_support(
            ExperienceEntry(
                record_id='sup-a', scope='fn:triage', key=k1, value=torch.full((8,), 1.5),
                text='Invoice #404 routes to billing.', task_ids=('t1',),
                site_id='triage', model_identity='model-A',
                evidence_source='oracle_verified', verification_outcome='passed',
                source_group='s-train-1', trace_id='call-1',
            ),
            expected_model_identity='model-A',
        )
        assert res_a['admitted'] is True

        res_b = kb.upsert_rule_or_support(
            ExperienceEntry(
                record_id='sup-b', scope='fn:triage', key=k1, value=torch.full((8,), 9.5),
                text='Model B private trace.', task_ids=('t2',),
                site_id='triage', model_identity='model-B',
                evidence_source='oracle_verified', verification_outcome='passed',
                source_group='s-train-2', trace_id='call-2',
            ),
            expected_model_identity='model-B',
        )
        assert res_b['admitted'] is True

        # 5) Versioned domain rule: v1 -> v2 supersedes v1; stale v1 replay ignored
        r1 = kb.upsert_rule_or_support(ExperienceEntry(
            record_id='rule:refund:v1', scope='fn:triage', key=k_rule, value=torch.full((8,), 2.0),
            text='Refund window is 30 days.', task_ids=(), kind='doc',
            site_id='triage', model_identity='model-A',
            evidence_source='human_correction', verification_outcome='passed',
            rule_id='refund', revision=1,
        ))
        assert r1['admitted'] is True and r1['revision'] == 1

        r2 = kb.upsert_rule_or_support(ExperienceEntry(
            record_id='rule:refund:v2', scope='fn:triage', key=k_rule, value=torch.full((8,), 3.0),
            text='Enterprise refund window is 14 days.', task_ids=(), kind='doc',
            site_id='triage', model_identity='model-A',
            evidence_source='human_correction', verification_outcome='passed',
            rule_id='refund', revision=2,
        ))
        assert r2['admitted'] is True and r2['revision'] == 2
        assert r2['superseded_record_id'] == 'rule:refund:v1'

        # Stale revision 1 replay must NOT overwrite revision 2
        stale = kb.upsert_rule_or_support(ExperienceEntry(
            record_id='rule:refund:v1-replay', scope='fn:triage', key=k_rule, value=torch.full((8,), 2.0),
            text='Stale 30 days.', task_ids=(), kind='doc',
            site_id='triage', model_identity='model-A',
            evidence_source='human_correction', verification_outcome='passed',
            rule_id='refund', revision=1,
        ))
        assert stale['admitted'] is False and stale['superseded'] is True

    # Fresh reopen (simulating process restart)
    with ScopedExperienceKB(kb_path, admission=admission, key_dim=4, value_dim=8, readonly=True) as kb2:
        # Model-A query retrieves sup-a and NOT model-B's sup-b
        hits_a, _ = kb2.retrieve(k1, scopes=['fn:triage'], model_identity='model-A', strict_model_identity=True)
        assert [h.record_id for h in hits_a] == ['sup-a']
        assert hits_a[0].site_id == 'triage'
        assert hits_a[0].model_identity == 'model-A'
        assert hits_a[0].evidence_source == 'oracle_verified'
        assert hits_a[0].verification_outcome == 'passed'
        assert hits_a[0].trace_id == 'call-1'

        # Stage-C variational slot retrieval also enforces model_identity isolation
        z_a, _k, _w, valid_a, _ls, meta_a = kb2.retrieve_variational_slots(
            k1, scopes=['fn:triage'], max_slots=4, model_identity='model-A', return_meta=True,
        )
        assert int(valid_a.sum()) == 1
        assert meta_a[0]['record_id'] == 'sup-a'
        assert torch.allclose(z_a[0, 0], torch.full((8,), 1.5))

        # Source-group exclusion prevents leakage
        hits_excl, _ = kb2.retrieve(k1, scopes=['fn:triage'], model_identity='model-A', exclude_source_groups=['s-train-1'])
        assert hits_excl == []

        # Rule query returns ONLY revision 2 (v1 was deleted)
        rule_hits, _ = kb2.retrieve(k_rule, scopes=['fn:triage'], model_identity='model-A')
        assert [h.record_id for h in rule_hits] == ['rule:refund:v2']
        assert rule_hits[0].rule_id == 'refund'
        assert rule_hits[0].revision == 2
        assert '14 days' in rule_hits[0].text
        active = kb2.get_active_rule('fn:triage', 'refund')
        assert active is not None and active.revision == 2 and '14 days' in active.text

    # Retracting rule at revision 3 deletes revision 2 cleanly across restarts
    with ScopedExperienceKB(kb_path, admission=admission, key_dim=4, value_dim=8, readonly=False) as kb3:
        retract = kb3.upsert_rule_or_support(ExperienceEntry(
            record_id='rule:refund:v3', scope='fn:triage', key=k_rule, value=torch.zeros(8),
            text='retracted', task_ids=(), kind='doc',
            site_id='triage', model_identity='model-A',
            evidence_source='human_correction', verification_outcome='failed_negative',
            rule_id='refund', revision=3,
        ))
        assert retract['retracted'] is True and retract['superseded_record_id'] == 'rule:refund:v2'

    with ScopedExperienceKB(kb_path, admission=admission, key_dim=4, value_dim=8, readonly=True) as kb4:
        assert kb4.get_active_rule('fn:triage', 'refund') is None
        rule_hits_after, _ = kb4.retrieve(k_rule, scopes=['fn:triage'], model_identity='model-A')
        assert rule_hits_after == []


def _build_frozen_t2_with_writer(tmp_path: Path):
    """Tiny LFM3 native engine + frozen T2 state (head + basis + LiveExperienceWriter)."""
    engine = _tiny_lfm3_engine(tmp_path)
    header = 'You are inside this call: f(x: string): string\n\nInstructions:\nCheck x.'
    messages = [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': header}]
    init_id = init_header_state(engine, messages, [], header)
    init_block = engine.store.get_native_state(init_id).block
    targets = tuple(sorted(target_parameters(engine.shared_model)))
    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(init_block)),
        targets=targets,
        rank=2,
        num_slots=4,
        value_dim=16,
        key_dim=8,
        num_heads=2,
        adapter_inner_rank=1,
        variational_kb=True,
    )
    torch.manual_seed(23)
    head = CompiledSiteHead(cfg)
    basis = create_learned_compiler_basis(engine, targets, cfg.rank)
    basis_id, adapter_id = basis.save_artifact(engine)
    basis.basis_id, basis.adapter_id = basis_id, adapter_id

    emb_dim = int(_engine_embedding_weight(engine).shape[-1])
    writer = LiveExperienceWriter(
        emb_dim,
        value_dim=cfg.value_dim,
        key_dim=cfg.key_dim,
        num_heads=cfg.num_heads,
        hidden_dim=32,
        variational=True,
    )
    state_path = tmp_path / 'best-compiler-state.pt'
    torch.save({
        'head': head.state_dict(),
        'basis': basis.state_dict(),
        'writer': writer.state_dict(),
        'writer_backend': 'embed',
        'step': 50,
        'config': cfg.to_dict(),
        'adapter_id': adapter_id,
        'learn_basis': True,
        'objective': 'mode-p',
    }, state_path)
    return engine, state_path, cfg, header, messages


@pytest.mark.parametrize('host_mode', ['standalone_t3', 'cohosted_http'])
def test_compiled_site_service_http_support_record_restart_and_rule_revision(held_manifest, tmp_path, host_mode):
    """End-to-end HTTP test on both standalone `t3_server` and co-hosted `serve/http.py`:
    records verified support & versioned domain rule revisions into live `ScopedExperienceKB` with frozen weights,
    enforces model_identity and HeldAdmission checks, and persists across a fresh server restart."""
    engine, state_path, cfg, header, messages = _build_frozen_t2_with_writer(tmp_path)
    admission = HeldAdmission.from_rows(ROWS, held_manifest)
    kb_path = tmp_path / 'live-hkb.sqlite'
    sidecar_jsonl = tmp_path / 'support-audit.jsonl'

    # Initialize empty SQLite KB with HeldAdmission
    with ScopedExperienceKB(kb_path, admission=admission, key_dim=cfg.key_dim, value_dim=cfg.value_dim):
        pass

    def _start_server(release_subdir: str):
        scoped_kb = ScopedExperienceKB(
            kb_path, admission=admission, key_dim=cfg.key_dim, value_dim=cfg.value_dim, readonly=True,
        )
        service = CompiledSiteService.from_t2_state(
            state_path=state_path,
            engine=engine,
            store=engine.store,
            release_root=tmp_path / release_subdir,
            policy_sha=engine.checkpoint_sha256,
            device='cpu',
            dtype=None,
            scoped_kb=scoped_kb,
            support_store_path=sidecar_jsonl,
        )
        if host_mode == 'standalone_t3':
            server = make_http_server(service, host='127.0.0.1', port=0)
        else:
            server = serve_http(engine, host='127.0.0.1', port=0, compile_site_service=service)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        port = server.server_address[1]
        return service, scoped_kb, server, thread, f'http://127.0.0.1:{port}'

    # --- Session 1 ---
    service1, kb1, server1, thread1, base_url1 = _start_server('releases-1')
    try:
        st, health = _http_json(f'{base_url1}/v1/natlang/compile-site/health')
        assert st == 200 and health['ok'] is True
        assert health['supportsRecordSupport'] is True
        policy_sha = health['policySha']

        # Wrong model_identity rejected (HTTP 400)
        st, err = _http_json(f'{base_url1}/v1/compiler/support/record', method='POST', body={
            'site_id': 'f',
            'lesson_text': 'Should fail due to wrong model identity.',
            'model_identity': 'wrong-policy-sha',
            'evidence_source': 'oracle_verified',
            'verification_outcome': 'passed',
            'task_ids': ['t1'],
        })
        assert st == 400

        # Held task rejected (HTTP 400)
        st, err = _http_json(f'{base_url1}/v1/compiler/support/record', method='POST', body={
            'site_id': 'f',
            'lesson_text': 'Should fail due to held task.',
            'model_identity': policy_sha,
            'evidence_source': 'oracle_verified',
            'verification_outcome': 'passed',
            'task_ids': ['held-x'],
        })
        assert st == 400

        # failed_negative rejected without polluting KB
        st, neg = _http_json(f'{base_url1}/v1/compiler/support/record', method='POST', body={
            'site_id': 'f',
            'lesson_text': 'Wrong child return.',
            'model_identity': policy_sha,
            'evidence_source': 'oracle_verified',
            'verification_outcome': 'failed_negative',
            'task_ids': ['t1'],
        })
        assert st == 200 and neg['admitted'] is False and neg['kbWritten'] is False

        # Record verified delayed support
        st, rec_sup = _http_json(f'{base_url1}/v1/compiler/support/record', method='POST', body={
            'site_id': 'f',
            'scope': 'fn:f',
            'query_text': 'Check x for invoice',
            'lesson_text': 'Verified support: Check x returns canonical tag.',
            'verified_result': 'canonical-tag',
            'model_identity': policy_sha,
            'evidence_source': 'oracle_verified',
            'verification_outcome': 'passed',
            'task_id': 't1',
            'source_group': 's-train-1',
            'trace_id': 'trace-sess1-1',
        })
        assert st == 200 and rec_sup['admitted'] is True and rec_sup['kbWritten'] is True

        # Insert domain rule v1 then revise to v2 (with frozen weights)
        st, r1 = _http_json(f'{base_url1}/v1/compiler/support/record', method='POST', body={
            'site_id': 'f',
            'scope': 'fn:f',
            'rule_id': 'tax-rate',
            'revision': 1,
            'lesson_text': 'Tax rate is 5 percent.',
            'model_identity': policy_sha,
            'evidence_source': 'human_correction',
            'verification_outcome': 'passed',
        })
        assert st == 200 and r1['admitted'] is True and r1['revision'] == 1

        st, r2 = _http_json(f'{base_url1}/v1/compiler/support/record', method='POST', body={
            'site_id': 'f',
            'scope': 'fn:f',
            'rule_id': 'tax-rate',
            'revision': 2,
            'lesson_text': 'Tax rate is 8.5 percent effective immediately.',
            'model_identity': policy_sha,
            'evidence_source': 'human_correction',
            'verification_outcome': 'passed',
        })
        assert st == 200 and r2['admitted'] is True and r2['revision'] == 2
        assert r2['supersededRecordId'] == 'rule:tax-rate:v1'
        gen_after_r2 = r2['kbGeneration']

        # Compile site immediately picks up updated KB generation with hits > 0
        st, comp1 = _http_json(f'{base_url1}/v1/natlang/compile-site', method='POST', body={
            'site_id': 'f',
            'header': header,
            'messages': messages,
            'scopes': ['fn:f'],
            'query_text': 'Tax rate is 8.5 percent effective immediately.',
        })
        assert st == 200 and comp1['kbGeneration'] == gen_after_r2
    finally:
        server1.shutdown()
        server1.server_close()
        service1.close()
        kb1.close()
        thread1.join(timeout=5.0)

    # --- Session 2: brand-new server + brand-new ScopedExperienceKB after restart (frozen weights!) ---
    service2, kb2, server2, thread2, base_url2 = _start_server('releases-2')
    try:
        # Direct rule query returns ONLY revision 2
        st, q_rule = _http_json(f'{base_url2}/v1/compiler/support/query', method='POST', body={
            'scopes': ['fn:f'],
            'rule_id': 'tax-rate',
        })
        assert st == 200
        assert len(q_rule['hits']) == 1
        assert q_rule['hits'][0]['ruleId'] == 'tax-rate'
        assert q_rule['hits'][0]['revision'] == 2
        assert '8.5 percent' in q_rule['hits'][0]['text']
        assert q_rule['hits'][0]['evidenceSource'] == 'human_correction'

        # Semantic query returns both the updated rule v2 and the verified support (NEVER rule v1!)
        st, q_all = _http_json(f'{base_url2}/v1/compiler/support/query', method='POST', body={
            'scopes': ['fn:f'],
            'query_text': 'Tax rate is 8.5 percent effective immediately.',
            'threshold': -1.0,
            'top_k': 8,
        })
        assert st == 200
        texts = [h['text'] for h in q_all['hits']]
        assert any('8.5 percent' in t for t in texts)
        assert not any('is 5 percent' in t for t in texts), 'superseded rule v1 must never return after restart'
        assert all(h['recordId'] != 'rule:tax-rate:v1' for h in q_all['hits'])
        assert any('canonical tag' in t for t in texts)

        # Excluding task t1 filters out the t1 support record while keeping the global domain rule
        st, q_excl = _http_json(f'{base_url2}/v1/compiler/support/query', method='POST', body={
            'scopes': ['fn:f'],
            'query_text': 'Check x for invoice',
            'exclude_tasks': ['t1'],
            'threshold': -1.0,
            'top_k': 8,
        })
        assert st == 200
        assert all('t1' not in h['taskIds'] for h in q_excl['hits'])
        assert any(h['ruleId'] == 'tax-rate' and h['revision'] == 2 for h in q_excl['hits'])

        # Audit JSONL sidecar recorded all entries atomically with schema_version=1
        audit_rows = [json.loads(line) for line in sidecar_jsonl.read_text('utf-8').splitlines() if line.strip()]
        assert len(audit_rows) >= 4
        assert all(row['schema_version'] == 1 for row in audit_rows)
        assert any(row.get('rule_id') == 'tax-rate' and row.get('revision') == 2 for row in audit_rows)
    finally:
        server2.shutdown()
        server2.server_close()
        service2.close()
        kb2.close()
        thread2.join(timeout=5.0)


def test_t3_server_support_store_sidecar_multiprocess_concurrent_writes(tmp_path: Path):
    """4 real concurrent Python processes appending 100 unique support records each to the same
    `t3_server.py` JSONL sidecar must preserve 400/400 records with 0 lost updates and 0 corruption."""
    sidecar = tmp_path / 'concurrent-support-audit.jsonl'
    # Pre-seed one valid JSON record WITHOUT a trailing newline to verify newline safety.
    sidecar.write_text(json.dumps({'schema_version': 1, 'record_id': 'seed-0'}), encoding='utf-8')

    num_workers = 4
    per_worker = 100
    expected_total = num_workers * per_worker
    neuralese_src = str(Path(__file__).resolve().parents[2] / 'training' / 'neuralese')
    worker_code = (
        'import sys\n'
        'from pathlib import Path\n'
        'sys.path.insert(0, sys.argv[1])\n'
        'from natlang_neuralese.compiler.t3_server import _append_jsonl_atomic\n'
        'target = Path(sys.argv[2])\n'
        'wid = int(sys.argv[3])\n'
        'count = int(sys.argv[4])\n'
        'for i in range(count):\n'
        '    _append_jsonl_atomic(target, {\n'
        '        "schema_version": 1,\n'
        '        "record_id": f"mp-w{wid}-i{i}",\n'
        '        "worker": wid,\n'
        '        "seq": i,\n'
        '        "site_id": "nl:concurrent_py.nl",\n'
        '        "verification_outcome": "passed",\n'
        '    })\n'
    )

    env = {**os.environ, 'CUDA_VISIBLE_DEVICES': ''}
    procs = [
        subprocess.Popen(
            [sys.executable, '-c', worker_code, neuralese_src, str(sidecar), str(w), str(per_worker)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=env,
        )
        for w in range(num_workers)
    ]
    for w, proc in enumerate(procs):
        out, err = proc.communicate(timeout=60)
        assert proc.returncode == 0, f'worker {w} failed ({proc.returncode}): {out}\n{err}'

    raw_lines = [line for line in sidecar.read_text('utf-8').splitlines() if line.strip()]
    assert len(raw_lines) == 1 + expected_total
    rows = [json.loads(line) for line in raw_lines]
    record_ids = {row['record_id'] for row in rows}
    assert 'seed-0' in record_ids
    expected_ids = {f'mp-w{w}-i{i}' for w in range(num_workers) for i in range(per_worker)}
    assert expected_ids.issubset(record_ids)
    assert len(record_ids) == 1 + expected_total
