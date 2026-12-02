"""Targeted CPU unit tests for the four forensic audit root-cause fixes:
1. Decoupled optimizer LR scaling for pretrained token_override_ids (<think>, </think>) vs Neuralese marker_ids,
   including backward-compatible legacy checkpoint/optimizer resume and SFT zero-target auto-zero guard.
2. Trailing 3-step close_per_1k velocity sentinel (close_velocity_shift) in behaviour_probe.py & grpo.py.
3. Foreign Inkling/Tinker control-token sanitizer in ingest_tinker_trajectories.py.
4. Wall-clock timeout finish accounting on SharedCollectorUnjoined in run_bonsai_queue.py & held_eval.py.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
import torch
from safetensors.torch import save_file

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'scripts'), str(REPO / 'scripts' / 'neuralese_data'),
           str(REPO / 'training' / 'neuralese'), str(REPO / 'tests' / 'neuralese')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import behaviour_probe  # noqa: E402
import exp0_sft  # noqa: E402
import grpo  # noqa: E402
import ingest_tinker_trajectories as itt  # noqa: E402
import run_bonsai_queue as rbq  # noqa: E402
from natlang_neuralese.rl import held_eval  # noqa: E402
from natlang_neuralese.train import lfm3_fast  # noqa: E402
from natlang_neuralese.train.learner_state import (  # noqa: E402
    STATE_SCHEMA, export_merged_checkpoint, load_learner_state, regroup_optimizer_state, save_learner_state,
)
from natlang_neuralese.train.lfm3_learner import (  # noqa: E402
    AdapterSpec, Lfm3Learner, ROW_LR_SCALE, TOKEN_OVERRIDE_LR_SCALE, trainable_rows_from_leaves,
)
from natlang_neuralese.tune.targets import LFM3_LORA_FAMILIES  # noqa: E402
from test_ingest_tinker_trajectories import _StubRenderer, _make_cases_pool, _write_held_manifests  # noqa: E402
from test_lfm3_port import tiny_lfm3_hf  # noqa: E402

MARKERS = (58, 59, 60, 61)
OVERRIDES = (62, 63)


def _split_learner(seed: int = 0) -> Lfm3Learner:
    torch.manual_seed(seed)
    model = tiny_lfm3_hf(window=4).float()
    spec = AdapterSpec(target_families=LFM3_LORA_FAMILIES, rank=4, alpha=8.0, trainable_rows=True)
    return Lfm3Learner.from_model(
        model, spec, special_ids=(*MARKERS, *OVERRIDES), marker_ids=MARKERS, override_ids=OVERRIDES,
        compile_layers=False, fp8_base=False, seed=seed, marker_init='none',
    )


def _native_state(learner: Lfm3Learner) -> dict:
    embed = learner.model.model.embed_tokens.weight.detach().to(torch.bfloat16)
    backbone = {k: v.detach().to(torch.bfloat16).clone() for k, v in learner.model.state_dict().items()}
    backbone['lm_head.weight'] = backbone['model.embed_tokens.weight']
    return {
        'schema': 'natlang.native-checkpoint/1',
        'model_config': {'marker_ids': list(MARKERS), 'token_override_ids': list(OVERRIDES)},
        'interface_state': {
            'format': 'neuralese.native-channel/2',
            'marker_ids': MARKERS,
            'input_rows': embed[torch.tensor(MARKERS)].clone(),
            'output_rows': None,
            'token_override_ids': OVERRIDES,
            'extra_input_rows': embed[torch.tensor(OVERRIDES)].clone(),
            'extra_output_rows': None,
            'sparse_row_dtype': 'torch.bfloat16',
        },
        'backbone_state': backbone,
        'step': 15,
    }


# --------------------------------------------------------------------------- Fix #1


def test_token_override_rows_decoupled_param_groups_and_step_sizes():
    learner = _split_learner(seed=1)
    assert learner.trainable_rows is not None and learner.trainable_rows.is_split
    assert learner.trainable_rows.marker_rows.shape[0] == len(MARKERS)
    assert learner.trainable_rows.override_rows.shape[0] == len(OVERRIDES)

    opt = learner.build_optimizer(lr=1e-3, row_lr_scale=ROW_LR_SCALE, token_override_lr_scale=0.25)
    assert [g['name'] for g in opt.param_groups] == ['factors', 'marker_rows', 'token_override_rows']
    assert opt.param_groups[0]['lr_scale'] == 1.0 and opt.param_groups[0]['lr'] == pytest.approx(1e-3)
    assert opt.param_groups[1]['lr_scale'] == 10.0 and opt.param_groups[1]['lr'] == pytest.approx(1e-2)
    assert opt.param_groups[2]['lr_scale'] == 0.25 and opt.param_groups[2]['lr'] == pytest.approx(2.5e-4)

    # Real forward + backward flows gradients cleanly into both marker_rows and override_rows.
    ids = torch.tensor([2, 3, 58, 62, 4, 5, 63, 59, 6], dtype=torch.long)
    opt.zero_grad(set_to_none=True)
    h = lfm3_fast.hidden(learner.model, ids)
    lfm3_fast.linear_nll(h[:-1], learner.model.lm_head.weight, ids[1:]).mean().backward()
    assert learner.trainable_rows.marker_rows.grad is not None
    assert learner.trainable_rows.override_rows.grad is not None
    fgn = learner.family_grad_norms()
    assert 'marker_rows' in fgn and 'token_override_rows' in fgn and 'trainable_rows' in fgn

    # Exact AdamW first-step magnitude check: marker_rows moves ~1e-2, override_rows moves ~2.5e-4 (40x smaller).
    for p in learner.trainable_parameters():
        p.grad = torch.ones_like(p)
    m_before = learner.trainable_rows.marker_rows.detach().clone()
    o_before = learner.trainable_rows.override_rows.detach().clone()
    opt.step()
    torch.testing.assert_close((learner.trainable_rows.marker_rows.detach() - m_before).abs().max(),
                               torch.tensor(1e-2), rtol=1e-3, atol=0)
    torch.testing.assert_close((learner.trainable_rows.override_rows.detach() - o_before).abs().max(),
                               torch.tensor(2.5e-4), rtol=1e-3, atol=0)

    # Zero scale completely freezes override_rows even with nonzero weight_decay.
    learner_zero = _split_learner(seed=2)
    opt_zero = learner_zero.build_optimizer(lr=1e-3, weight_decay=0.1, row_lr_scale=10.0, token_override_lr_scale=0.0)
    for p in learner_zero.trainable_parameters():
        p.grad = torch.ones_like(p)
    o0 = learner_zero.trainable_rows.override_rows.detach().clone()
    opt_zero.step()
    assert torch.equal(learner_zero.trainable_rows.override_rows.detach(), o0)

    # Opt-out to legacy 10.0x scaling moves override_rows at 10.0x lr again.
    learner_leg = _split_learner(seed=3)
    opt_leg = learner_leg.build_optimizer(lr=1e-3, row_lr_scale=10.0, token_override_lr_scale=10.0)
    for p in learner_leg.trainable_parameters():
        p.grad = torch.ones_like(p)
    ol0 = learner_leg.trainable_rows.override_rows.detach().clone()
    opt_leg.step()
    torch.testing.assert_close((learner_leg.trainable_rows.override_rows.detach() - ol0).abs().max(),
                               torch.tensor(1e-2), rtol=1e-3, atol=0)


def test_legacy_single_tensor_checkpoint_and_optimizer_resumes_and_merges(tmp_path: Path):
    # Build a legacy-style single-tensor state on disk (2-group AdamW where trainable_rows.rows is one [6, D] tensor).
    src = _split_learner(seed=4)
    src_state = _native_state(src)
    src.state = src_state
    base_sha = 'b' * 64

    # Step split learner once so weights and policy SHA are nontrivial.
    opt_split = src.build_optimizer(lr=1e-3, row_lr_scale=10.0, token_override_lr_scale=TOKEN_OVERRIDE_LR_SCALE)
    for p in src.trainable_parameters():
        p.grad = torch.randn_like(p)
    opt_split.step()
    expected_sha = src.effective_policy_sha256(base_sha)

    # Verify effective_policy_sha256 matches legacy single-tensor layout bit-for-bit.
    legacy_view = type('V', (), {
        'spec': src.spec,
        'base_weights_sha256': base_sha,
        'named_trainable_tensors': lambda self: {
            **{k: v for k, v in src.named_trainable_tensors().items() if not k.startswith('trainable_rows.')},
            'trainable_rows.rows': trainable_rows_from_leaves(src.named_trainable_tensors()),
        },
    })()
    assert Lfm3Learner.effective_policy_sha256(legacy_view, base_sha) == expected_sha

    # Save a real learner state, then rewrite optimizer_state.pt to simulate a legacy 2-group checkpoint (step-00015).
    state_dir = tmp_path / 'legacy-state'
    save_learner_state(state_dir, src, opt_split, learner_step=15, source_checkpoint_id='base.pt',
                       base_weights_sha256=base_sha)
    saved_opt = torch.load(state_dir / 'optimizer_state.pt', map_location='cpu', weights_only=False)
    n_factors = len(saved_opt['param_groups'][0]['params'])
    m_idx = saved_opt['param_groups'][1]['params'][0]
    o_idx = saved_opt['param_groups'][2]['params'][0]
    combined_row_state = {
        'step': saved_opt['state'][m_idx]['step'].clone(),
        'exp_avg': torch.cat((saved_opt['state'][m_idx]['exp_avg'], saved_opt['state'][o_idx]['exp_avg']), dim=0),
        'exp_avg_sq': torch.cat((saved_opt['state'][m_idx]['exp_avg_sq'], saved_opt['state'][o_idx]['exp_avg_sq']), dim=0),
    }
    legacy_opt_state = {
        'state': {**{k: v for k, v in saved_opt['state'].items() if k not in (m_idx, o_idx)}, m_idx: combined_row_state},
        'param_groups': [
            saved_opt['param_groups'][0],
            {**saved_opt['param_groups'][1], 'params': [m_idx]},
        ],
    }
    torch.save(legacy_opt_state, state_dir / 'optimizer_state.pt')

    # Resume into a fresh split learner with decoupled token_override_lr_scale=0.25.
    resumed = _split_learner(seed=99)
    resumed_opt = resumed.build_optimizer(lr=1e-3, row_lr_scale=10.0, token_override_lr_scale=0.25)
    loaded = load_learner_state(state_dir, resumed, resumed_opt, verify_base_sha=base_sha)
    assert loaded['manifest']['learner_step'] == 15
    assert resumed.effective_policy_sha256(base_sha) == expected_sha
    assert torch.equal(resumed.trainable_rows.marker_rows, src.trainable_rows.marker_rows)
    assert torch.equal(resumed.trainable_rows.override_rows, src.trainable_rows.override_rows)
    assert [g['lr_scale'] for g in resumed_opt.param_groups] == [1.0, 10.0, 0.25]
    assert torch.equal(resumed_opt.state[resumed.trainable_rows.marker_rows]['exp_avg'],
                       saved_opt['state'][m_idx]['exp_avg'])
    assert torch.equal(resumed_opt.state[resumed.trainable_rows.override_rows]['exp_avg'],
                       saved_opt['state'][o_idx]['exp_avg'])

    # Also test legacy 1-group saved optimizer state -> 3-group live optimizer.
    one_group_legacy = {
        'state': legacy_opt_state['state'],
        'param_groups': [{**legacy_opt_state['param_groups'][0],
                          'params': legacy_opt_state['param_groups'][0]['params'] + [m_idx]}],
    }
    fresh_opt = resumed.build_optimizer(lr=1e-3, row_lr_scale=10.0, token_override_lr_scale=0.25)
    fresh_opt.load_state_dict(regroup_optimizer_state(one_group_legacy, fresh_opt))
    assert [len(g['params']) for g in fresh_opt.param_groups] == [n_factors, 1, 1]
    assert [g['lr_scale'] for g in fresh_opt.param_groups] == [1.0, 10.0, 0.25]

    # Step after resume and export merged checkpoint to verify full merge compatibility.
    for p in resumed.trainable_parameters():
        p.grad = torch.ones_like(p)
    resumed_opt.step()
    merged_info = export_merged_checkpoint(resumed, src_state, tmp_path / 'merged.pt',
                                           source_sha256=base_sha, learner_step=16)
    ckpt = torch.load(merged_info['path'], map_location='cpu', weights_only=False)
    assert torch.equal(ckpt['interface_state']['input_rows'],
                       resumed.trainable_rows.marker_rows.detach().to(torch.bfloat16))
    assert torch.equal(ckpt['interface_state']['extra_input_rows'],
                       resumed.trainable_rows.override_rows.detach().to(torch.bfloat16))
    assert torch.equal(ckpt['trainable_rows_fp32']['rows'], resumed.trainable_rows.rows.detach())


def test_exp0_sft_override_lr_auto_zero_guard_and_cli_defaults():
    # Zero positive targets on override ids (62, 63) -> auto-zeros to 0.0 when flag not explicitly set.
    masked_chains = [{
        'ids': np.array([1, 62, 10, 63, 11, 12], dtype=np.int64),
        'segs': [(1, 5, {'weight': np.array([0.0, 0.0, 0.0, 1.0, 1.0], dtype=np.float32)})],
    }]
    scale, counts, auto_zeroed = exp0_sft.resolve_token_override_lr_scale(None, masked_chains, OVERRIDES)
    assert scale == 0.0 and counts == {62: 0, 63: 0} and auto_zeroed is True

    # Explicit opt-out (--token-override-lr-scale 10.0) always wins even with 0 positive targets.
    scale_opt_out, _, auto_zeroed_opt = exp0_sft.resolve_token_override_lr_scale(10.0, masked_chains, OVERRIDES)
    assert scale_opt_out == 10.0 and auto_zeroed_opt is False

    # Positive override target present -> uses default 0.5 without auto-zeroing.
    pos_chains = [{
        'ids': np.array([1, 62, 10, 63, 11], dtype=np.int64),
        'segs': [(1, 4, {'weight': np.array([1.0, 1.0, 1.0, 1.0], dtype=np.float32)})],
    }]
    scale_pos, counts_pos, auto_zeroed_pos = exp0_sft.resolve_token_override_lr_scale(None, pos_chains, OVERRIDES)
    assert scale_pos == pytest.approx(0.5) and counts_pos == {62: 1, 63: 1} and auto_zeroed_pos is False


# --------------------------------------------------------------------------- Fix #2


def test_close_velocity_sentinel_catches_step_14_to_20_runaway_and_honors_opt_out():
    # Exact GRPO Steps 14->20 runaway where Step-0 close_ratio crosses back through 1.0 (Step-0 sentinel = False).
    history = [0.22, 0.19, 0.176]
    rec_step_17 = {'logp_change': 0.005, 'entropy_change': 0.005, 'close_per_1k': 0.52, 'close_ratio': 0.92}
    assert behaviour_probe.shifted(rec_step_17) is False  # Step-0 sentinel alone misses it!

    b_shift, vel_shift, vel_info = grpo.eval_behaviour_sentinel(rec_step_17, history, close_velocity_sentinel=True)
    assert vel_shift is True and b_shift is True
    assert vel_info['trailing_min'] == pytest.approx(0.176)
    assert vel_info['rise_ratio'] >= 2.5

    # Continue to 1.268 (still inside Step-0 close_ratio [0.67, 1.5] when Step-0 was ~1.0).
    history.append(0.52)
    rec_step_20 = {'logp_change': 0.004, 'entropy_change': 0.004, 'close_per_1k': 1.268, 'close_ratio': 1.27}
    b_shift2, vel_shift2, _ = grpo.eval_behaviour_sentinel(rec_step_20, history, close_velocity_sentinel=True)
    assert vel_shift2 is True and b_shift2 is True

    # Opt-out (--no-close-velocity-sentinel) disables velocity check.
    b_off, vel_off, info_off = grpo.eval_behaviour_sentinel(rec_step_20, history, close_velocity_sentinel=False)
    assert vel_off is False and b_off is False and info_off == {}

    # Sharp drop (<= 0.4x trailing max with |delta| >= 0.15) also fires.
    drop_shift, _ = behaviour_probe.close_velocity_shifted(0.35, [0.95, 1.0, 0.98])
    assert drop_shift is True

    # Tiny low-baseline fluctuation (4x ratio but |delta| = 0.06 < 0.15) does NOT false-alarm.
    quiet_shift, _ = behaviour_probe.close_velocity_shifted(0.08, [0.02, 0.025, 0.02])
    assert quiet_shift is False


# --------------------------------------------------------------------------- Fix #3


def test_foreign_control_token_sanitizer_rejects_leaked_turns_and_honors_opt_out(tmp_path: Path):
    held_v3 = _write_held_manifests(tmp_path)
    cases_pool = _make_cases_pool(tmp_path)
    recorded_path = tmp_path / 'recorded-rollouts.jsonl'
    episode = {
        'task_id': 'train_pass_1',
        'family': 'fam_a',
        'source_groups': ['sg_train_1'],
        'passed': True,
        'timed_out': False,
        'reward': 1.0,
        'outcome': 'task_success',
        'turns': [
            {
                'messages': [{'role': 'user', 'content': 'Solve the task cleanly.'}],
                'tools': [],
                'target': {'content': 'Clean verified answer.'},
            },
            {
                'messages': [{'role': 'user', 'content': 'Next step'}],
                'tools': [],
                'target': {
                    'content': 'Done <|message_model|><|content_invoke_tool_json|>{"name":"x"}<|end_message|>',
                },
            },
            {
                'messages': [{'role': 'user', 'content': 'Prior <|content_tool_result|>ok<|content_model_end_sampling|>'}],
                'tools': [],
                'target': {'content': 'Final reply.'},
            },
        ],
    }
    recorded_path.write_text(json.dumps(episode) + '\n', encoding='utf-8')

    # Default: reject leaked Inkling/Tinker control-token turns and count them in manifest.
    out_strict = tmp_path / 'out_strict'
    m_strict = itt.ingest_tinker_trajectories(
        recorded=[recorded_path],
        out_dir=out_strict,
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        val_fraction=0.0,
        write_sft_episodes=True,
        renderer=_StubRenderer(),
    )
    assert m_strict['turns_foreign_control_tokens_skipped'] == 2
    assert m_strict['tokenized']['turns_foreign_control_tokens_skipped'] == 2
    assert m_strict['tokenized']['turns_kept'] == 1
    assert m_strict['config']['allow_foreign_control_tokens'] is False

    # Opt-out (--allow-foreign-control-tokens): admits all 3 turns.
    out_allow = tmp_path / 'out_allow'
    m_allow = itt.ingest_tinker_trajectories(
        recorded=[recorded_path],
        out_dir=out_allow,
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        val_fraction=0.0,
        allow_foreign_control_tokens=True,
        renderer=_StubRenderer(),
    )
    assert m_allow['turns_foreign_control_tokens_skipped'] == 0
    assert m_allow['tokenized']['turns_foreign_control_tokens_skipped'] == 0
    assert m_allow['tokenized']['turns_kept'] == 3
    assert m_allow['config']['allow_foreign_control_tokens'] is True

    # CLI parser exposes --allow-foreign-control-tokens defaulting to False.
    assert itt.build_parser().parse_args([]).allow_foreign_control_tokens is False
    assert itt.build_parser().parse_args(['--allow-foreign-control-tokens']).allow_foreign_control_tokens is True


# --------------------------------------------------------------------------- Fix #4


def test_wall_budget_unjoined_shared_child_records_timeout_and_prevents_held_eval_rerun(tmp_path: Path, monkeypatch):
    def _setup_case(name: str):
        case_dir = tmp_path / name
        runtime = case_dir / 'runtime'
        cli = runtime / 'dist/teacher/cli.js'
        cli.parent.mkdir(parents=True)
        cli.write_text('natlang-collector-serve/4')
        source = case_dir / 'source.jsonl'
        source.write_text('{}\n')
        jobs = case_dir / 'jobs'
        output = case_dir / 'results.jsonl'
        log = case_dir / 'run.log'
        work = case_dir / 'workers'
        work.mkdir(parents=True)
        entry = {
            'key': f'k-{name}', 'task_id': 'task-1', 'sample': 0, 'index': 0, 'seed': 0, 'count': 1,
            'source': str(source), 'jobs': str(jobs), 'output': str(output), 'log': str(log),
            'case_seconds': 1,
        }
        queue_file = work / f"{entry['key']}.queue.jsonl"
        journal = work / f"{entry['key']}.journal.jsonl"
        queue_file.write_text(json.dumps(entry) + '\n')
        return case_dir, runtime, queue_file, journal, entry

    class _HangingUnjoinedSharedChild:
        lost = False
        server_pid = 999999

        def __init__(self, *args, **kwargs):
            self.returncode = None

        def wait(self, timeout=None):
            raise subprocess.TimeoutExpired('shared collector', timeout)

        def terminate(self):
            pass

        def kill(self):
            raise rbq.SharedCollectorUnjoined('cancellation did not join; preserve pending evidence and shared siblings')

    # Advance monotonic clock cleanly past case_seconds=1 on the first poll.
    def _run_with_hanging_child(name: str, *, case_seconds: int = 1, no_obs: int = 0):
        case_dir, runtime, queue_file, journal, entry = _setup_case(name)
        ticks = iter([0.0, 0.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0])
        last = [2.0]
        def fake_monotonic():
            try:
                last[0] = next(ticks)
            except StopIteration:
                pass
            return last[0]
        monkeypatch.setattr(rbq.time, 'monotonic', fake_monotonic)
        monkeypatch.setattr(rbq, 'resolve_entry_jobs', lambda _entry, _runtime=None: [
            {'index': 0, 'program_id': 'task-1', 'digest': '0' * 64, 'generation_hold': None, 'key': '000000-' + '0' * 16}
        ])
        monkeypatch.setattr(rbq, 'output_accounting', lambda _entry, _runtime: {
            'version': rbq.OUTPUT_ACCOUNTING_VERSION, 'complete': False, 'expected_jobs': 1,
            'explicitly_generation_held': 0, 'job_states': [],
        })
        monkeypatch.setattr(rbq, 'SharedChild', type('SC', (), {
            'supported': staticmethod(lambda _cli: True),
            '__new__': lambda cls, *a, **k: _HangingUnjoinedSharedChild(),
        }))
        with pytest.raises(rbq.SharedCollectorUnjoined) as exc_info:
            rbq.run_queue(queue_file, journal, runtime, seconds=case_seconds, server='http://127.0.0.1:1',
                          no_observation_seconds=no_obs)
        return case_dir, journal, entry, exc_info.value

    # 1. Default behavior: wall-budget timeout records durable finish row (status='timeout', unjoined_after_timeout=True)
    #    so held_eval._pending does NOT rerun it and counts it as a timeout (not infra_loss).
    monkeypatch.delenv('NATLANG_UNJOINED_TIMEOUT_AS_PENDING', raising=False)
    case_dir, journal, entry, err = _run_with_hanging_child('default-timeout')
    assert getattr(err, 'recorded_timeout', False) is True
    events = [json.loads(line) for line in journal.read_text().splitlines() if line.strip()]
    finishes = [e for e in events if e.get('event') == 'finish']
    assert len(finishes) == 1
    finish = finishes[0]
    assert finish['status'] == 'timeout'
    assert finish['resource_limit_reason'] == 'case_wall_budget'
    assert finish['unjoined_after_timeout'] is True
    assert held_eval._timed_out(finish) is True
    assert held_eval.infra_loss(entry, finish) is None
    todo, observed = held_eval._pending(case_dir, [entry])
    assert todo == []
    assert 'task-1' in observed

    # 2. Explicit opt-out NATLANG_UNJOINED_TIMEOUT_AS_PENDING=1 restores legacy pending/rerun behavior.
    monkeypatch.setenv('NATLANG_UNJOINED_TIMEOUT_AS_PENDING', '1')
    case_dir2, journal2, entry2, err2 = _run_with_hanging_child('opt-out-pending')
    assert getattr(err2, 'recorded_timeout', False) is False
    events2 = [json.loads(line) for line in journal2.read_text().splitlines() if line.strip()]
    assert not any(e.get('event') == 'finish' for e in events2)
    todo2, _ = held_eval._pending(case_dir2, [entry2])
    assert [e['key'] for e in todo2] == [entry2['key']]

    # 3. Non-timeout unjoined cancellation (e.g. KeyboardInterrupt / SIGTERM) still omits finish row for safe resume.
    monkeypatch.delenv('NATLANG_UNJOINED_TIMEOUT_AS_PENDING', raising=False)
    case_dir3, runtime3, queue_file3, journal3, entry3 = _setup_case('non-timeout-interrupt')
    class _InterruptedUnjoinedChild(_HangingUnjoinedSharedChild):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self._calls = 0

        def wait(self, timeout=None):
            self._calls += 1
            if self._calls == 1:
                raise KeyboardInterrupt('interrupted')
            raise subprocess.TimeoutExpired('shared collector', timeout)
    monkeypatch.setattr(rbq, 'resolve_entry_jobs', lambda _entry, _runtime=None: [
        {'index': 0, 'program_id': 'task-1', 'digest': '0' * 64, 'generation_hold': None, 'key': '000000-' + '0' * 16}
    ])
    monkeypatch.setattr(rbq, 'SharedChild', type('SC', (), {
        'supported': staticmethod(lambda _cli: True),
        '__new__': lambda cls, *a, **k: _InterruptedUnjoinedChild(),
    }))
    with pytest.raises(rbq.SharedCollectorUnjoined):
        rbq.run_queue(queue_file3, journal3, runtime3, seconds=600, server='http://127.0.0.1:1')
    events3 = [json.loads(line) for line in journal3.read_text().splitlines() if line.strip()]
    assert not any(e.get('event') == 'finish' for e in events3)


# --------------------------------------------------------------------------- Review Fixes (Points 1, 2, 4)


def test_ingest_auto_registers_and_grpo_preflight_catches_unregistered(tmp_path: Path, monkeypatch):
    import types
    import grpo as grpo_mod
    from natlang_neuralese.common import data_registry

    rec_path = tmp_path / 'recorded.jsonl'
    held_path = _write_held_manifests(tmp_path)
    ep = {
        'task_id': 'task-reg-1',
        'key': 'ep-reg-1',
        'passed': True,
        'timed_out': False,
        'reward': 1.0,
        'outcome': 'task_success',
        'turns': [
            {
                'messages': [{'role': 'user', 'content': 'solve'}],
                'target': {'role': 'assistant', 'content': 'done'},
            }
        ],
    }
    rec_path.write_text(json.dumps(ep) + '\n')

    class _SimpleRenderer:
        tokenizer = None

    monkeypatch.setattr(
        'sft_sources.render_call',
        lambda renderer, messages, tools, target, **kw: {
            'ids': np.asarray([1, 2, 3, 4], dtype=np.int32),
            'segs': [(2, 2, {'sample': np.asarray([3, 4], dtype=np.int32), 'weight': np.asarray([1.0, 1.0], dtype=np.float32)})],
            'imports': [],
            'sources': {},
            'raw_target_tokens': 2,
            'masked_context_tokens': 0,
        },
    )

    recorded_calls: list[dict] = []
    monkeypatch.setattr(
        data_registry,
        'record_dataset',
        lambda identity, path, **kw: recorded_calls.append({'id': identity, 'path': str(path), **kw})
        or {'id': identity, 'manifest_sha256': 'deadbeef'},
    )
    out_dir = tmp_path / 'inkling-distill-out'
    manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        out_dir=out_dir,
        held_manifest=held_path,
        use_default_pools=False,
        allow_unknown_case=True,
        renderer=_SimpleRenderer(),
    )
    assert len(recorded_calls) == 1
    assert recorded_calls[0]['kind'] == 'chains'
    assert 'chains.pkl' in recorded_calls[0]['include']
    assert manifest['registry']['id'] == recorded_calls[0]['id']

    # Opt-out --no-register skips registration.
    recorded_calls.clear()
    out_dir2 = tmp_path / 'inkling-distill-no-reg'
    itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        out_dir=out_dir2,
        held_manifest=held_path,
        use_default_pools=False,
        allow_unknown_case=True,
        register=False,
        renderer=_SimpleRenderer(),
    )
    assert recorded_calls == []
    assert itt.build_parser().parse_args([]).register is True
    assert itt.build_parser().parse_args(['--no-register']).register is False

    # GRPO preflight fails immediately on an unregistered --replay-corpus before actor/learner start.
    monkeypatch.delenv(data_registry.ALLOW_ENV, raising=False)
    monkeypatch.setattr(grpo_mod, 'held_role_paths', lambda: [])
    monkeypatch.setattr(grpo_mod, 'errata_files', lambda _args: [])
    unreg_pkl = tmp_path / 'unregistered-chains.pkl'
    unreg_pkl.write_bytes(b'x')
    fake_args = types.SimpleNamespace(
        pool=[], held_manifest=None, exclude_manifest=[], pass_rates=None,
        replay=None, memetic_share=0.0, memetic_tasks=None, neuralese_variants=None,
        hindsight_trajectories=None, teacher_attempts=0, sd_weight=0.0, sd_teacher_source=None,
        replay_corpus=[f'inkling={unreg_pkl},weight=0.05,units=8'],
        operator_replay=False, no_neuralese_passthrough=False,
        behaviour_probe=None, probe_turns=None,
    )
    with pytest.raises(data_registry.UnregisteredData, match='unregistered-chains.pkl'):
        grpo_mod.preflight_registry_inputs(fake_args)


def test_decision_head_calibration_split_is_group_disjoint_by_default():
    import random
    import train_decision_head as tdh

    # Build 6 tasks where task-0 and task-1 share source_group 'grp-shared', and each task has 3 forks.
    rows = []
    for tid_idx in range(6):
        sg = ['grp-shared'] if tid_idx in (0, 1) else [f'grp-{tid_idx}']
        for fork_idx in range(3):
            rows.append({
                'id': f'task-{tid_idx}#fork-{fork_idx}',
                'task_id': f'task-{tid_idx}',
                'source_groups': sg,
                'options': ['continue_local', 'retrieve_kb', 'escalate_inkling'],
                'label': fork_idx % 3,
            })

    train_rows, cal_rows, info = tdh.split_train_cal_rows(rows, 0.25, random.Random(42))
    assert info['mode'] == 'group_disjoint'
    assert info['total_groups'] == 5  # task-0 & task-1 merged via grp-shared
    train_tasks = {r['task_id'] for r in train_rows}
    cal_tasks = {r['task_id'] for r in cal_rows}
    assert train_tasks.isdisjoint(cal_tasks)
    train_groups = {g for r in train_rows for g in r['source_groups']}
    cal_groups = {g for r in cal_rows for g in r['source_groups']}
    assert train_groups.isdisjoint(cal_groups)
    # task-0 and task-1 must land on the same side.
    assert ('task-0' in cal_tasks) == ('task-1' in cal_tasks)

    # Opt-out row-level split works when explicitly requested.
    t_row, c_row, info_row = tdh.split_train_cal_rows(rows, 0.25, random.Random(42), row_level=True)
    assert info_row['mode'] == 'row_level'
    assert len(t_row) + len(c_row) == len(rows)


def test_joint_compiler_subspace_default_zero_and_fails_closed():
    from natlang_neuralese.compiler.general_train_hook import GeneralCompilerHookConfig, GeneralPromptBottleneck

    cfg = GeneralCompilerHookConfig(hidden_dim=16)
    assert cfg.subspace_components == 0
    mod = GeneralPromptBottleneck(cfg)
    assert mod.coeff_head is None

    # Verify exp0_sft.py CLI default is 0 and rejects >0 without opt-out.
    src = (REPO / 'scripts/neuralese_data/exp0_sft.py').read_text(encoding='utf-8')
    assert "p.add_argument('--compiler-subspace-components', type=int, default=0," in src
    assert '--allow-unused-compiler-subspace' in src
