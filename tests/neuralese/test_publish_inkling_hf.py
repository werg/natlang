from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from scripts.neuralese_data import publish_inkling_hf as pub


def _make_fake_adapter(tmp_path: Path, *, corrupt_manifest: bool = False) -> Path:
    d = tmp_path / 'exported-lora-step300'
    d.mkdir(parents=True)
    cfg = {
        'base_model_name_or_path': None,
        'inference_mode': False,
        'peft_type': 'LORA',
        'r': 32,
        'lora_alpha': 32,
        'target_modules': 'all-linear',
    }
    (d / 'adapter_config.json').write_text(json.dumps(cfg), encoding='utf-8')
    payload = b'fake-safetensors-bytes-for-unit-test'
    (d / 'adapter_model.safetensors').write_bytes(payload)
    sha = hashlib.sha256(payload).hexdigest()
    if corrupt_manifest:
        sha = '0' * 64
    manifest = {
        'commit': '3f639ce2c117dc37530e4b6949f0cc147e635e29',
        'files': [
            {'file': 'adapter_config.json', 'bytes': 10, 'sha256': 'abc'},
            {'file': 'adapter_model.safetensors', 'bytes': len(payload), 'sha256': sha},
        ],
    }
    (d / 'tinker-export-manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
    return d


def test_patch_adapter_config_does_not_mutate():
    raw = {'base_model_name_or_path': None, 'inference_mode': False, 'r': 32}
    patched = pub.patch_adapter_config(raw, base_model='thinkingmachines/Inkling-2-Mini')
    assert raw['base_model_name_or_path'] is None
    assert raw['inference_mode'] is False
    assert patched['base_model_name_or_path'] == 'thinkingmachines/Inkling-2-Mini'
    assert patched['inference_mode'] is True
    assert patched['r'] == 32


def test_verify_adapter_dir_checks_sha(tmp_path: Path):
    good = _make_fake_adapter(tmp_path / 'good')
    info = pub.verify_adapter_dir(good)
    assert info['adapter_bytes'] > 0
    assert len(info['adapter_sha256']) == 64

    bad = _make_fake_adapter(tmp_path / 'bad', corrupt_manifest=True)
    with pytest.raises(ValueError, match='sha256 mismatch'):
        pub.verify_adapter_dir(bad)


def test_should_promote_candidate_rules():
    cur = {'episodes': 64, 'passed': 32, 'pass_rate': 0.5, 'mean_graded': 0.55, 'provider_failures': 0}

    ok, _ = pub.should_promote_candidate(None, cur)
    assert ok

    ok, reason = pub.should_promote_candidate(cur, {**cur, 'pass_rate': 0.5625, 'passed': 36})
    assert ok and 'improved' in reason

    ok, _ = pub.should_promote_candidate(cur, {**cur, 'mean_graded': 0.60})
    assert ok

    ok, _ = pub.should_promote_candidate(cur, {**cur, 'pass_rate': 0.48, 'mean_graded': 0.70})
    assert not ok

    ok, reason = pub.should_promote_candidate(cur, {**cur, 'pass_rate': 0.90, 'provider_failures': 10})
    assert not ok and 'provider failures' in reason


def test_stage_and_card_update_end_to_end(tmp_path: Path):
    adapter_dir = _make_fake_adapter(tmp_path)
    manifest_jsonl = tmp_path / 'unseen.jsonl'
    manifest_jsonl.write_text(
        '\n'.join([
            json.dumps({
                'family': 'ext_browsecomp_rl_deep_research_json_browsecomp_plus',
                'provider_failure': False,
                'episodes': [{'outcome': 'task_success', 'graded': 1.0, 'turns': 4, 'completion_tokens': 500}],
            }),
            json.dumps({
                'family': 'ext_browsecomp_rl_deep_research_json_browsecomp_plus',
                'provider_failure': False,
                'episodes': [{'outcome': 'semantic_mismatch', 'graded': 0.2, 'turns': 6, 'completion_tokens': 700}],
            }),
        ]) + '\n',
        encoding='utf-8',
    )
    rl_jsonl = tmp_path / 'rl-train.jsonl'
    rl_jsonl.write_text(
        json.dumps({
            'step': 300,
            'episodes': 16,
            'passed': 10,
            'turns_trained': 80,
            'updated': True,
            'rubric_counts': {'program_authoring': 8, 'repo_swe': 8},
            'rubric_pass_rates': {'program_authoring': 1.0, 'repo_swe': 0.25},
        }) + '\n',
        encoding='utf-8',
    )

    ledger = tmp_path / 'ledger.json'
    stage = tmp_path / 'stage'
    rc = pub.main([
        '--ledger', str(ledger),
        '--stage-dir', str(stage),
        '--adapter-dir', str(adapter_dir),
        '--step', '300',
        '--version', 'champion-step-000300',
        '--unseen-manifest', f'Deep Research|Test suite|{manifest_jsonl}',
        '--rl-stage', f'Idiomatic GSPO v3|{rl_jsonl}',
        '--notes', 'Initial step-300 champion',
    ])
    assert rc == 0
    patched_cfg = json.loads((stage / 'adapter_config.json').read_text(encoding='utf-8'))
    assert patched_cfg['base_model_name_or_path'] == 'thinkingmachines/Inkling-2-Mini'
    assert patched_cfg['inference_mode'] is True
    assert (stage / 'adapter_model.safetensors').is_symlink()

    readme = (stage / 'README.md').read_text(encoding='utf-8')
    assert 'https://github.com/werg/natlang' in readme
    assert 'https://werg.github.io/natlang/' in readme
    assert 'base_model_relation: adapter' in readme
    assert '50.0%' in readme
    assert 'program_authoring' in readme

    # Now update card-only with matched held-out eval
    base_eval = tmp_path / 'base_eval.json'
    champ_eval = tmp_path / 'champ_eval.json'
    base_eval.write_text(json.dumps({
        'suite': 'held-v3-stratified-32',
        'episodes': 32, 'passed': 12, 'pass_rate': 0.375, 'mean_graded': 0.40, 'mean_turns': 7.5, 'provider_failures': 0,
    }), encoding='utf-8')
    champ_eval.write_text(json.dumps({
        'suite': 'held-v3-stratified-32',
        'episodes': 32, 'passed': 18, 'pass_rate': 0.5625, 'mean_graded': 0.61, 'mean_turns': 6.2, 'provider_failures': 0,
    }), encoding='utf-8')

    stage2 = tmp_path / 'stage2'
    rc = pub.main([
        '--ledger', str(ledger),
        '--stage-dir', str(stage2),
        '--card-only',
        '--base-held-eval-json', str(base_eval),
        '--held-eval-json', str(champ_eval),
    ])
    assert rc == 0
    readme2 = (stage2 / 'README.md').read_text(encoding='utf-8')
    assert '+18.8 pts' in readme2
    assert not (stage2 / 'adapter_model.safetensors').exists()

    # Gate rejects a weaker candidate
    weak_eval = tmp_path / 'weak_eval.json'
    weak_eval.write_text(json.dumps({
        'suite': 'held-v3-stratified-32',
        'episodes': 32, 'passed': 16, 'pass_rate': 0.50, 'mean_graded': 0.52, 'mean_turns': 6.5, 'provider_failures': 0,
    }), encoding='utf-8')
    stage3 = tmp_path / 'stage3'
    rc = pub.main([
        '--ledger', str(ledger),
        '--stage-dir', str(stage3),
        '--adapter-dir', str(adapter_dir),
        '--step', '340',
        '--held-eval-json', str(weak_eval),
        '--gate-against-current',
    ])
    assert rc == 0
    assert not stage3.exists()
    assert json.loads(ledger.read_text(encoding='utf-8'))['current_champion']['step'] == 300


def test_eval_inkling_held_summary_compatible_with_publisher():
    from scripts.neuralese_data.eval_inkling_held import summarize_scored_rollouts

    rows = [
        {
            'family': 'fam_a',
            'outcome': 'task_success',
            'turns': [{}, {}, {}, {}],
            'reward': {'graded': 1.0, 'execution_efficiency': {'model_calls': 4, 'generated_tokens': 300}},
        },
        {
            'family': 'fam_a',
            'outcome': 'semantic_mismatch',
            'turns': [{}, {}, {}, {}, {}, {}],
            'reward': {'graded': 0.25, 'execution_efficiency': {'generated_tokens': 500}},
        },
        {
            'family': 'fam_b',
            'reward': {'outcome': 'task_success', 'graded_reward': 1.0, 'efficiency': {'model_calls': 2, 'completion_tokens': 200}},
        },
    ]
    summary = summarize_scored_rollouts(
        rows,
        expected_episodes=4,
        suite='held-v3-stratified-24x2',
        suite_description='Test suite',
        model_label='step-300',
        sampler_path='tinker://test/rl-step-000300',
        elapsed_s=12.3,
    )
    assert summary['episodes'] == 4
    assert summary['passed'] == 2
    assert summary['pass_rate'] == 0.5
    assert summary['mean_turns'] == 4.0
    assert summary['mean_completion_tokens'] == 333.3
    assert summary['provider_failures'] == 1
    ok, _ = pub.should_promote_candidate(None, {**summary, 'provider_failures': 0})
    assert not ok  # The missing episode still disqualifies this summary.

    # Verify runtime imports referenced inside run_held_eval exist.
    from scripts.neuralese_data.tinker_natlang import load_tinker_api_key, load_tinker_renderer_and_tokenizer
    from scripts.neuralese_data.tinker_rl_loop import TinkerSamplingProxy

    assert callable(load_tinker_api_key)
    assert callable(load_tinker_renderer_and_tokenizer)
    assert TinkerSamplingProxy is not None


def test_export_from_tinker_places_key_file_before_subcommand(monkeypatch, tmp_path: Path):
    captured: list[list[str]] = []

    def fake_run(cmd, check=False):
        captured.append(list(cmd))
        return None

    monkeypatch.setattr(pub.subprocess, 'run', fake_run)
    pub.export_from_tinker(
        state_path='tinker://test/weights/rl-state-000340',
        key_file=Path('/tmp/fake-key'),
        out_dir=tmp_path / 'out',
        export_name='champion-step-000340',
    )
    assert len(captured) == 1
    cmd = captured[0]
    assert cmd.index('--key-file') < cmd.index('export')
    assert '--state-path' in cmd[cmd.index('export') + 1 :]


def test_export_from_tinker_prefers_external_path_without_training_client(monkeypatch, tmp_path: Path):
    captured: list[list[str]] = []

    def fake_run(cmd, check=False):
        captured.append(list(cmd))
        return None

    monkeypatch.setattr(pub.subprocess, 'run', fake_run)
    pub.export_from_tinker(
        state_path='tinker://test/weights/rl-state-000480',
        external_path='tinker://test/external_weights/rl-external-000480',
        key_file=Path('/tmp/fake-key'),
        out_dir=tmp_path / 'out',
        export_name='champion-v7-step-000480',
    )
    assert len(captured) == 1
    cmd = captured[0]
    assert '--external-path' in cmd
    assert '--state-path' not in cmd




def test_confirmation_requires_independent_matched_complete_tasks():
    ids = list('abcdef')
    selection = {'sampler_path': 'new', 'evidence': {'groups': ['selection']}}
    def measured(path, wins):
        return dict(sampler_path=path, provider_failures=0, episodes=6, passed=wins, evidence=dict(
            ids=ids, groups=ids, settings={'samples': 1}, cases_sha256='cases', series={'key': 's'},
            code={'git_commit': 'pin', 'dirty': False}, outcomes=[[k, 0, i < wins] for i, k in enumerate(ids)]))
    old, new = measured('old', 0), measured('new', 6)
    check = pub.independent_confirmation
    assert check(selection, old, new, 'old', 'new')['promote']
    assert not check(selection, old, measured('new', 5), 'old', 'new')['promote']
    with pytest.raises(ValueError, match='fresh'):
        check(selection, old, new, 'old', 'new', ['a'])
    with pytest.raises(ValueError, match='identity'):
        check(selection, old, new, 'old', 'other')
    with pytest.raises(ValueError, match='complete'):
        check(selection, old, dict(new, provider_failures=1), 'old', 'new')
    new['evidence']['outcomes'][0][1] = 100
    with pytest.raises(ValueError, match='seeds'):
        check(selection, old, new, 'old', 'new')
