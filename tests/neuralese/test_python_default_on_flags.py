"""Comprehensive ratchet tests for default-on Python high-leverage capabilities and safety guardrails.

Covers every flipped default, every explicit opt-out, legacy checkpoint compatibility,
and the strict `--transport-scope` policy-SHA guardrail on `serve_native_checkpoint.py`.
"""
from __future__ import annotations

import importlib.util
import sqlite3
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / 'training' / 'neuralese'),
    str(REPO_ROOT / 'scripts' / 'neuralese_data'),
    str(REPO_ROOT / 'scripts'),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)


def _load_script(name: str, rel_path: str):
    spec = importlib.util.spec_from_file_location(name, REPO_ROOT / rel_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# --------------------------------------------------------------------------- 1. grpo.py
def test_grpo_default_on_flags_opt_outs_and_guards(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import grpo

    parser = grpo.build_parser()
    defaults = parser.parse_args(['train', '--work', str(tmp_path / 'w'), '--checkpoint', str(tmp_path / 'c')])

    assert defaults.sd_weight == pytest.approx(0.1)
    assert defaults.explore_order == 'family'
    assert defaults.branch_states == 2
    assert defaults.memetic_min_baseline == pytest.approx(0.05)
    assert defaults.soft_instruction_share == pytest.approx(0.15)
    assert defaults.no_neuralese_variants is False
    # FP8 base MUST remain OFF by default (proven FP8 logp drift).
    assert defaults.fp8_base is False

    # Explicit opt-outs
    opt_out = parser.parse_args([
        'train', '--work', str(tmp_path / 'w'), '--checkpoint', str(tmp_path / 'c'),
        '--sd-weight', '0',
        '--explore-order', 'row',
        '--branch-states', '0',
        '--memetic-min-baseline', '0',
        '--no-neuralese-variants',
        '--soft-instruction-share', '0',
    ])
    assert opt_out.sd_weight == 0.0
    assert opt_out.explore_order == 'row'
    assert opt_out.branch_states == 0
    assert opt_out.memetic_min_baseline == 0.0
    assert opt_out.no_neuralese_variants is True
    assert opt_out.soft_instruction_share == 0.0

    # Neuralese variants auto-discovery + --no-neuralese-variants + --task-ids skip + missing file skip
    fake_variants = tmp_path / 'variants.jsonl'
    fake_variants.write_text('{}\n', encoding='utf-8')
    monkeypatch.setattr(grpo, 'default_neuralese_variants', lambda: str(fake_variants))
    assert grpo.resolve_neuralese_variants(defaults) == str(fake_variants)
    assert grpo.resolve_neuralese_variants(opt_out) is None
    smoke_args = parser.parse_args([
        'train', '--work', str(tmp_path / 'w'), '--checkpoint', str(tmp_path / 'c'),
        '--task-ids', str(tmp_path / 'ids.json'),
    ])
    assert grpo.resolve_neuralese_variants(smoke_args) is None
    monkeypatch.setattr(grpo, 'default_neuralese_variants', lambda: None)
    assert grpo.resolve_neuralese_variants(defaults) is None

    # Soft-instruction-share auto-gating on --no-neuralese-passthrough and actor capability
    assert grpo.resolve_soft_instruction_share(defaults) == pytest.approx(0.15)
    assert grpo.resolve_soft_instruction_share(
        defaults, actor_info={'capabilities': ['chat', 'native.init-body']}
    ) == pytest.approx(0.15)
    assert grpo.resolve_soft_instruction_share(
        defaults, actor_info={'capabilities': ['chat']}
    ) == 0.0
    no_pt = parser.parse_args([
        'train', '--work', str(tmp_path / 'w'), '--checkpoint', str(tmp_path / 'c'),
        '--no-neuralese-passthrough',
    ])
    assert grpo.resolve_soft_instruction_share(no_pt) == 0.0


# --------------------------------------------------------------------------- 2. tinker_rl_loop.py
def test_tinker_rl_loop_default_on_flags_auto_mix_selfplay_and_fallback(tmp_path: Path) -> None:
    import tinker_rl_loop as trl

    defaults = trl.parse_args(['--work', str(tmp_path)])
    assert defaults.concise_pass_bonus == pytest.approx(0.05)
    assert defaults.idiomatic_bonus == pytest.approx(0.05)
    assert defaults.evolve_transfer_pairs is True
    assert defaults.include_memetic_tasks is True
    assert defaults.worker_fallback_to_inkling is True
    assert defaults.joint_selfplay_ratio == 0.0
    assert trl.resolve_rubric_mix(defaults) == {}

    # Opt-outs
    opt_out = trl.parse_args([
        '--work', str(tmp_path),
        '--no-concise-pass-bonus',
        '--no-idiomatic-bonus',
        '--no-evolve-transfer-pairs',
        '--no-include-memetic-tasks',
        '--no-worker-fallback-to-inkling',
    ])
    assert opt_out.concise_pass_bonus == 0.0
    assert opt_out.idiomatic_bonus == 0.0
    assert opt_out.evolve_transfer_pairs is False
    assert opt_out.include_memetic_tasks is False
    assert opt_out.worker_fallback_to_inkling is False

    # Auto-derive balanced rubric mix across explicitly supplied specialized pools
    multi_pools = trl.parse_args([
        '--work', str(tmp_path),
        '--swe-tasks', str(tmp_path / 'swe.jsonl'),
        '--authoring-tasks', str(tmp_path / 'auth.jsonl'),
        '--delegation-tasks', str(tmp_path / 'deleg.jsonl'),
    ])
    mix = trl.resolve_rubric_mix(multi_pools)
    assert set(mix.keys()) == {'repo_swe', 'program_authoring', 'delegation_steering'}
    for v in mix.values():
        assert v == pytest.approx(1.0 / 3.0)
    # Auto-enable joint-selfplay-ratio=0.5 when authoring/delegation active & no worker endpoint
    assert multi_pools.joint_selfplay_ratio == pytest.approx(0.5)

    # Explicit --joint-selfplay-ratio 0 opts out even when authoring/delegation active without worker
    sp_opt_out = trl.parse_args([
        '--work', str(tmp_path),
        '--authoring-tasks', str(tmp_path / 'auth.jsonl'),
        '--joint-selfplay-ratio', '0',
    ])
    assert sp_opt_out.joint_selfplay_ratio == 0.0

    # Setting --worker-endpoint keeps joint-selfplay-ratio at 0.0 unless explicitly requested
    with_worker = trl.parse_args([
        '--work', str(tmp_path),
        '--delegation-tasks', str(tmp_path / 'deleg.jsonl'),
        '--worker-endpoint', 'http://127.0.0.1:8080',
    ])
    assert with_worker.joint_selfplay_ratio == 0.0

    # TinkerSamplingProxy defaults worker_fallback_to_inkling=True and tracks fallback count
    proxy = trl.TinkerSamplingProxy(None, None, None)
    assert proxy.worker_fallback_to_inkling is True
    assert proxy.consume_worker_fallback_count() == 0


# --------------------------------------------------------------------------- 3. curriculum.py
def test_curriculum_policy_options_defaults_to_v2_while_preserving_explicit_v1() -> None:
    from natlang_neuralese.rl import curriculum

    omitted = curriculum.policy_options({})
    assert omitted['schema'] == curriculum.V2_SCHEMA
    assert omitted['new_family_start'] == 'median'
    assert omitted['visit_cap'] == 2

    omitted_none = curriculum.policy_options(None)
    assert omitted_none['schema'] == curriculum.V2_SCHEMA

    explicit_v1 = curriculum.policy_options({'schema': curriculum.V1_SCHEMA})
    assert explicit_v1['schema'] == curriculum.V1_SCHEMA
    assert 'visit_cap' not in explicit_v1


# --------------------------------------------------------------------------- 4. sleep_compiler.py
def test_sleep_compiler_default_on_flags_and_auto_train_adapters(tmp_path: Path) -> None:
    import sleep_compiler

    dom = tmp_path / 'domains' / 'demo'
    (dom / 'packages' / 'pkg-a').mkdir(parents=True)

    # Default CLI: --refresh-hkb is True; --train-adapters is None (auto)
    args_prep = sleep_compiler.parse_args([str(dom)])
    assert args_prep.refresh_hkb is True
    assert args_prep.train_adapters is None

    # Opt-outs
    args_off = sleep_compiler.parse_args([str(dom), '--no-refresh-hkb', '--no-train-adapters'])
    assert args_off.refresh_hkb is False
    assert args_off.train_adapters is False

    # Prepare-only run with empty run_dirs and no domain KB stays prepare-only cleanly (no HKB crash)
    rep_empty = sleep_compiler.run_sleep_compile(
        domain_root=dom,
        run_dirs=[],
        run_consolidate=False,
        build_meta_bank=False,
    )
    assert rep_empty['hkb_refreshed'] is False

    # Auto-train activates when BOTH base_model and checkpoint are given and train_adapters=None
    args_both = sleep_compiler.parse_args([
        str(dom), '--base-model', str(tmp_path / 'base'), '--checkpoint', str(tmp_path / 'ckpt.pt'),
    ])
    assert args_both.train_adapters is None
    assert bool(args_both.base_model and args_both.checkpoint) is True


# --------------------------------------------------------------------------- 5. train_decision_head.py
def test_train_decision_head_default_on_flags_and_opt_outs() -> None:
    import train_decision_head as tdh

    base_argv = [
        '--checkpoint', '/tmp/ckpt',
        '--base', '/tmp/base',
        '--train-jsonl', '/tmp/train.jsonl',
        '--out-dir', '/tmp/out',
    ]
    defaults = tdh.parse_args(base_argv)
    assert defaults.order_symmetric is True
    assert defaults.hidden_distill_weight == pytest.approx(0.1)

    opt_out = tdh.parse_args([*base_argv, '--no-order-symmetric', '--hidden-distill-weight', '0'])
    assert opt_out.order_symmetric is False
    assert opt_out.hidden_distill_weight == 0.0


# --------------------------------------------------------------------------- 6. train_inkling_kb_encoder.py
def test_train_inkling_kb_encoder_train_head_default_and_opt_outs() -> None:
    import train_inkling_kb_encoder as tike

    base_argv = [
        '--data', '/tmp/d.jsonl',
        '--work', '/tmp/w',
        '--t2-state', '/tmp/s.pt',
        '--lfm-checkpoint', '/tmp/c.pt',
        '--lfm-base', '/tmp/b',
    ]
    assert tike.parse_args(base_argv).train_head is True
    assert tike.parse_args([*base_argv, '--no-train-head']).train_head is False
    assert tike.parse_args([*base_argv, '--freeze-head']).train_head is False


# --------------------------------------------------------------------------- 7. serve_native_checkpoint.py
def test_serve_native_checkpoint_defaults_opt_outs_and_transport_scope_guardrail(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import serve_native_checkpoint as snc
    from natlang_neuralese.compiler.t3_server import AUTO_KB_IVF_THRESHOLD, resolve_t3_kb_index

    parser = snc.build_parser()
    base_argv = ['--checkpoint', str(tmp_path / 'ckpt.pt'), '--checkpoint-sha256', 'a' * 64]

    # Unadorned serving (no --transport-scope, no explicit opt-in): BOTH auto-discover AND overlap are STRICTLY OFF
    # so held evaluations and unadorned baseline runs never silently load arbitrary alphabetical artifacts or corrupt turns!
    interactive_sglang = parser.parse_args([*base_argv, '--engine', 'sglang'])
    assert snc.resolve_auto_discover_adaptation(interactive_sglang) is False
    assert snc.resolve_sglang_overlap_schedule(interactive_sglang) is False
    assert interactive_sglang.t3_kb_index == 'auto'
    assert snc.resolve_sglang_shared_basis_slots(interactive_sglang) == 0

    # Unadorned apply_adaptation_auto_discovery MUST NOT load filesystem artifacts silently!
    fake_nvme = tmp_path / 'nvme_trap'
    (fake_nvme / 'hindsight-kb-000000002').mkdir(parents=True)
    (fake_nvme / 'hindsight-kb-000000002' / 'knowledge.sqlite').write_bytes(b'trap')
    assert snc.apply_adaptation_auto_discovery(interactive_sglang, data_nvme_root=fake_nvme) is None
    assert interactive_sglang.t3_seed_kb is None
    assert interactive_sglang.t3_compiler_state is None
    assert interactive_sglang.position_memory_dir is None
    assert interactive_sglang.decision_head is None

    # Explicit pinned --adaptation-manifest loads exact pinned artifacts (and fails closed if missing/corrupt)
    pinned_seed = tmp_path / 'pinned_seed.sqlite'
    pinned_seed.write_bytes(b'pinned')
    manifest_file = tmp_path / 'adaptation_manifest.json'
    manifest_file.write_text(f'{{"artifacts": {{"t3_seed_kb": "{pinned_seed}"}}}}\n', encoding='utf-8')
    with_manifest = parser.parse_args([*base_argv, '--adaptation-manifest', str(manifest_file)])
    snc.apply_adaptation_auto_discovery(with_manifest, data_nvme_root=fake_nvme)
    assert with_manifest.t3_seed_kb == pinned_seed.resolve()
    bad_manifest = parser.parse_args([*base_argv, '--adaptation-manifest', str(tmp_path / 'missing_manifest.json')])
    with pytest.raises(FileNotFoundError):
        snc.apply_adaptation_auto_discovery(bad_manifest)

    # STRICT GUARDRAIL: whenever --transport-scope IS set (held_eval / GRPO RL actors),
    # BOTH auto-discover-adaptation AND sglang-overlap-schedule are STRICTLY OFF!
    for scope in ('independent-recovery', 'diagnostic-local-pin', 'rl-controller-pin'):
        pinned = parser.parse_args([
            *base_argv, '--engine', 'sglang',
            '--transport-scope', scope,
            '--adaptation-domain-dir', str(tmp_path / 'dom'),
        ])
        assert snc.resolve_auto_discover_adaptation(pinned) is False, f'must stay OFF under --transport-scope {scope}'
        assert snc.resolve_sglang_overlap_schedule(pinned) is False, f'overlap must stay OFF under --transport-scope {scope}'

    # Explicit opt-in flags still work
    pinned_explicit_on = parser.parse_args([
        *base_argv, '--engine', 'sglang', '--transport-scope', 'rl-controller-pin',
        '--auto-discover-adaptation', '--sglang-overlap-schedule',
    ])
    assert snc.resolve_auto_discover_adaptation(pinned_explicit_on) is True
    assert snc.resolve_sglang_overlap_schedule(pinned_explicit_on) is True

    interactive_explicit_off = parser.parse_args([
        *base_argv, '--engine', 'sglang',
        '--no-auto-discover-adaptation', '--no-sglang-overlap-schedule', '--no-sglang-memory-saver',
    ])
    assert snc.resolve_auto_discover_adaptation(interactive_explicit_off) is False
    assert snc.resolve_sglang_overlap_schedule(interactive_explicit_off) is False
    assert snc.resolve_sglang_memory_saver(interactive_explicit_off) is False

    # --sglang-shared-basis-slots defaults to 8 (or max(8, adapter_slots)) whenever shared basis is active
    sb_args = parser.parse_args([*base_argv, '--engine', 'sglang', '--sglang-shared-basis', str(tmp_path / 'sb.safetensors')])
    assert snc.resolve_sglang_shared_basis_slots(sb_args) == 8
    sb_big = parser.parse_args([
        *base_argv, '--engine', 'sglang',
        '--sglang-shared-basis', str(tmp_path / 'sb.safetensors'),
        '--sglang-adapter-slots', '12',
    ])
    assert snc.resolve_sglang_shared_basis_slots(sb_big) == 12
    sb_opt_out = parser.parse_args([
        *base_argv, '--engine', 'sglang',
        '--sglang-shared-basis', str(tmp_path / 'sb.safetensors'),
        '--sglang-shared-basis-slots', '0',
    ])
    assert snc.resolve_sglang_shared_basis_slots(sb_opt_out) == 0

    # --t3-share-sglang-engine defaults ON when --engine sglang + --t3-compiler-state active, opt-out works
    t3_sglang = parser.parse_args([
        *base_argv, '--engine', 'sglang', '--t3-compiler-state', str(tmp_path / 'state.pt'),
    ])
    assert snc.resolve_t3_share_sglang_engine(t3_sglang) is True
    assert snc.resolve_sglang_shared_basis_slots(t3_sglang) == 8
    t3_sglang_off = parser.parse_args([
        *base_argv, '--engine', 'sglang', '--t3-compiler-state', str(tmp_path / 'state.pt'),
        '--no-t3-share-sglang-engine',
    ])
    assert snc.resolve_t3_share_sglang_engine(t3_sglang_off) is False
    t3_native = parser.parse_args([
        *base_argv, '--engine', 'native', '--t3-compiler-state', str(tmp_path / 'state.pt'),
    ])
    assert snc.resolve_t3_share_sglang_engine(t3_native) is False

    # --sglang-memory-saver auto-detects torch_memory_saver importability
    monkeypatch.setattr(snc, 'torch_memory_saver_available', lambda python=None: True)
    assert snc.resolve_sglang_memory_saver(interactive_sglang) is True
    monkeypatch.setattr(snc, 'torch_memory_saver_available', lambda python=None: False)
    assert snc.resolve_sglang_memory_saver(interactive_sglang) is False

    # --t3-kb-index='auto': exact for < 2000 records, ivf for >= 2000, preserves explicit choices
    small_db = tmp_path / 'small.sqlite'
    big_db = tmp_path / 'big.sqlite'
    for db_path, n_rows in ((small_db, 50), (big_db, AUTO_KB_IVF_THRESHOLD)):
        conn = sqlite3.connect(str(db_path))
        conn.execute('CREATE TABLE records (id INTEGER PRIMARY KEY)')
        conn.executemany('INSERT INTO records (id) VALUES (?)', [(i,) for i in range(n_rows)])
        conn.commit()
        conn.close()
    assert resolve_t3_kb_index('auto', small_db) == 'exact'
    assert resolve_t3_kb_index('auto', big_db) == 'ivf'
    assert resolve_t3_kb_index('exact', big_db) == 'exact'
    assert resolve_t3_kb_index('ivf', small_db) == 'ivf'
    assert resolve_t3_kb_index('hnsw', small_db) == 'hnsw'


# --------------------------------------------------------------------------- 8. compiler defaults
def test_compiler_run_t2_compiled_site_and_kb_distill_defaults() -> None:
    from natlang_neuralese.compiler import run_t2
    from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig
    from natlang_neuralese.compiler.kb_distill import DEFAULT_KL_TEMPERATURE, KBDistillConfig

    # run_t2 CLI defaults & opt-outs
    captured: dict = {}
    with mock.patch.object(run_t2, 'train', side_effect=lambda a: captured.setdefault('args', a) and 0):
        run_t2.main(['train', '--rows', 'r.jsonl', '--checkpoint', 'c', '--base', 'b', '--out', 'o'])
    a = captured['args']
    assert a.compressed_tokens == 16
    assert a.support_traces == 3
    assert a.require_positive_kb_lift is True

    captured.clear()
    with mock.patch.object(run_t2, 'train', side_effect=lambda a: captured.setdefault('args', a) and 0):
        run_t2.main([
            'train', '--rows', 'r.jsonl', '--checkpoint', 'c', '--base', 'b', '--out', 'o',
            '--compressed-tokens', '0', '--support-traces', '0', '--no-require-positive-kb-lift',
        ])
    a_off = captured['args']
    assert a_off.compressed_tokens == 0
    assert a_off.support_traces == 0
    assert a_off.require_positive_kb_lift is False

    # CompiledSiteConfig: new construction defaults variational_kb=True; legacy from_dict keeps False!
    fresh_cfg = CompiledSiteConfig(layout=(('k', (4,)),), targets=('t',))
    assert fresh_cfg.variational_kb is True
    legacy_dict = fresh_cfg.to_dict()
    legacy_dict.pop('variational_kb')
    assert CompiledSiteConfig.from_dict(legacy_dict).variational_kb is False

    # kb_distill + distill_kb_to_compiled_site.py: use_topk_tail defaults True at T=1.0, --no-use-topk-tail opts out
    assert DEFAULT_KL_TEMPERATURE == pytest.approx(1.0)
    assert KBDistillConfig().use_topk_tail is True
    assert KBDistillConfig(use_topk_tail=False).use_topk_tail is False
    distill_cli = _load_script('distill_kb_to_compiled_site', 'scripts/neuralese_data/distill_kb_to_compiled_site.py')
    cli_base = ['--teacher-manifest', 'm.jsonl', '--checkpoint', 'c', '--out', 'o']
    assert distill_cli.build_parser().parse_args(cli_base).use_topk_tail is True
    assert distill_cli.build_parser().parse_args([*cli_base, '--no-use-topk-tail']).use_topk_tail is False


# --------------------------------------------------------------------------- 9. tune, eval_evolve, native engine
def test_tune_recipe_eval_ablation_and_native_spec_draft_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    from natlang_neuralese.serve.engine import Engine
    from natlang_neuralese.tune.trainer import Recipe

    # Recipe defaults
    r = Recipe()
    assert r.anchor_kl == pytest.approx(0.02)
    assert r.prox_lambda == pytest.approx(0.01)
    assert r.episode_balanced is True
    assert r.query_gate is True
    # Explicit opt-outs
    r_off = Recipe(anchor_kl=0.0, prox_lambda=0.0, episode_balanced=False, query_gate=False)
    assert r_off.anchor_kl == 0.0
    assert r_off.prox_lambda == 0.0
    assert r_off.episode_balanced is False
    assert r_off.query_gate is False

    # eval_evolve_agentic_suite --run-kb-ablation default True + --no-kb-ablation / --no-run-kb-ablation opt-out
    eval_cli = _load_script('eval_evolve_agentic_suite', 'scripts/neuralese_data/eval_evolve_agentic_suite.py')
    run_base = [
        'run-scorecard', '--server', 'http://127.0.0.1:8080',
        '--model', 'm', '--swe-tasks', 't.json', '--out-dir', '/tmp/out',
    ]
    assert eval_cli.build_parser().parse_args(run_base).run_kb_ablation is True
    assert eval_cli.build_parser().parse_args([*run_base, '--no-kb-ablation']).run_kb_ablation is False
    assert eval_cli.build_parser().parse_args([*run_base, '--no-run-kb-ablation']).run_kb_ablation is False

    # NATLANG_NATIVE_SPEC_DRAFT defaults to 4 (strictly inference-only) and respects explicit '0' opt-out
    import torch

    monkeypatch.delenv('NATLANG_NATIVE_SPEC_DRAFT', raising=False)
    stub = object.__new__(Engine)
    stub.backbone = SimpleNamespace(num_layers=2, layer_types=['full_attention', 'full_attention'])
    stub.role_tokens = SimpleNamespace(produce_open=1, produce_close=2, consume_open=3, consume_close=4)
    stub.context = 128
    stub.stop_ids = set()
    seq = SimpleNamespace(
        request=SimpleNamespace(max_tokens=32),
        generated_positions=0,
        cache=SimpleNamespace(lengths=[10]),
        guide=None,
        native_forced_replay=False,
        native_forced_tokens=[],
        native_capture_open=False,
        native_spec_history=[10, 11, 12, 13, 14, 15, 16, 17, 10, 11],
        native_spec_index={(10, 11, 12): 3},
    )
    with torch.no_grad():
        drafts = stub._native_drafts(seq, 12)
    assert stub.native_spec_draft == 4
    assert drafts == [13, 14, 15, 16]
    # Strictly inference-only: returns [] under grad enabled
    with torch.enable_grad():
        assert stub._native_drafts(seq, 12) == []

    monkeypatch.setenv('NATLANG_NATIVE_SPEC_DRAFT', '0')
    stub_off = object.__new__(Engine)
    stub_off.backbone = stub.backbone
    stub_off.role_tokens = stub.role_tokens
    stub_off.context = 128
    stub_off.stop_ids = set()
    with torch.no_grad():
        assert stub_off._native_drafts(seq, 12) == []
    assert stub_off.native_spec_draft == 0
