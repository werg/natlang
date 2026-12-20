#!/usr/bin/env python3
"""Run a matched held-out NatLang evaluation on Thinking Machines Tinker ($0.00 free tier).

Reuses ``TinkerSamplingProxy`` (with concurrent ``compute_logprobs`` decision scoring and
historical tool-call sanitization) together with ``task_rollouts.prepare`` / ``run_bonsai_queue.py``
/ ``task_rollouts.score`` so base ``Inkling-2-Mini`` and any tuned LoRA checkpoint are judged on
identical tasks, seeds, harness settings, and exact-oracle scoring.

Outputs a JSON summary directly compatible with ``publish_inkling_hf.py --held-eval-json`` and
``--base-held-eval-json``.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

REPO = Path(__file__).resolve().parents[2]
_NEURALESE_SRC = REPO / 'training' / 'neuralese'
for _p in (str(_NEURALESE_SRC), str(REPO)):
    if _p not in sys.path:
        sys.path.insert(0, _p)


def summarize_scored_rollouts(
    rollouts: list[dict[str, Any]],
    *,
    expected_episodes: int,
    suite: str,
    suite_description: str,
    model_label: str,
    sampler_path: str | None,
    elapsed_s: float,
) -> dict[str, Any]:
    """Build a publish_inkling_hf-compatible held-out evaluation summary."""
    outcomes: dict[str, int] = {}
    families: dict[str, list[int]] = {}
    passed = 0
    graded_sum = 0.0
    turns_sum = 0.0
    tok_sum = 0.0
    provider_failures = max(0, expected_episodes - len(rollouts))

    for row in rollouts:
        reward_info = row.get('reward') if isinstance(row.get('reward'), dict) else {}
        outcome = str(reward_info.get('outcome') or row.get('outcome') or 'unknown')
        outcomes[outcome] = outcomes.get(outcome, 0) + 1
        fam = str(row.get('family') or 'unknown')
        fc = families.setdefault(fam, [0, 0])
        fc[1] += 1
        if outcome == 'task_success':
            passed += 1
            fc[0] += 1
        if outcome in ('provider_failure', 'infra_lost'):
            provider_failures += 1
        graded = reward_info.get('graded')
        if graded is None:
            graded = reward_info.get('graded_reward')
        if graded is None:
            graded = reward_info.get('quality')
        if graded is None:
            graded = reward_info.get('reward')
        if graded is None:
            graded = 1.0 if outcome == 'task_success' else 0.0
        graded_sum += float(graded or 0.0)
        eff = (
            reward_info.get('execution_efficiency')
            if isinstance(reward_info.get('execution_efficiency'), dict)
            else reward_info.get('efficiency')
            if isinstance(reward_info.get('efficiency'), dict)
            else {}
        )
        raw_turns = eff.get('model_calls')
        if raw_turns is None:
            raw_turns = row.get('turns')
        turns = len(raw_turns) if isinstance(raw_turns, list) else float(raw_turns or 0.0)
        toks = eff.get('generated_tokens')
        if toks is None:
            toks = eff.get('completion_tokens')
        if toks is None:
            toks = row.get('completion_tokens') or 0
        turns_sum += float(turns)
        tok_sum += float(toks or 0.0)

    denom = max(expected_episodes, len(rollouts), 1)
    scored_denom = max(len(rollouts), 1)
    return {
        'suite': suite,
        'suite_description': suite_description,
        'model_label': model_label,
        'sampler_path': sampler_path or '',
        'evaluated_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'elapsed_s': round(elapsed_s, 1),
        'episodes': denom,
        'scored_episodes': len(rollouts),
        'passed': passed,
        'pass_rate': round(passed / denom, 4),
        'mean_graded': round(graded_sum / denom, 4),
        'mean_turns': round(turns_sum / scored_denom, 2),
        'mean_completion_tokens': round(tok_sum / scored_denom, 1),
        'provider_failures': provider_failures,
        'outcomes': outcomes,
        'families': {
            k: {'passed': v[0], 'total': v[1], 'pass_rate': round(v[0] / max(v[1], 1), 4)}
            for k, v in sorted(families.items())
        },
    }


def paired_evidence(args, tasks, scored):
    from natlang_neuralese.common.code_provenance import code_provenance
    from natlang_neuralese.common.hashing import sha256_file_hex
    from natlang_neuralese.rl.held_eval import _row_groups, series

    cases = [json.loads(line) for line in tasks.read_text().splitlines() if line.strip()]
    return {
        'cases_sha256': sha256_file_hex(tasks),
        'groups': sorted({key for row in cases for key in _row_groups(row) | {row['id']} if key}),
        'ids': sorted(row['id'] for row in cases),
        'code': code_provenance(),
        'series': series(),
        'settings': {key: getattr(args, key) for key in (
            'base_model', 'temperature', 'top_p', 'max_tokens', 'case_seconds', 'seed_base',
            'max_model_requests', 'max_turns', 'samples', 'max_workers', 'sample_timeout_s')},
        'outcomes': [[r['task_id'], r['seed'], r['outcome'] == 'task_success'] for r in scored],
    }


def run_held_eval(args: argparse.Namespace) -> dict[str, Any]:
    from natlang_neuralese.common.jsonio import read_jsonl

    out_dir = Path(args.out_dir)
    if args.score_only:
        scored = list(read_jsonl(out_dir / 'rollouts.jsonl'))
        expected = len(list(read_jsonl(out_dir / 'queue.jsonl'))) if (out_dir / 'queue.jsonl').is_file() else len(scored)
        summary = summarize_scored_rollouts(
            scored,
            expected_episodes=expected,
            suite=args.suite,
            suite_description=args.suite_description,
            model_label=args.model_label or args.sampler_path or args.base_model,
            sampler_path=args.sampler_path,
            elapsed_s=0.0,
        )
        summary_path = out_dir / 'eval_summary.json'
        summary_path.write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n', encoding='utf-8')
        print(json.dumps({'event': 'held_eval_done', 'summary_path': str(summary_path), **summary}, indent=2), flush=True)
        return summary

    import tinker
    from natlang_neuralese.rl import task_rollouts
    from scripts.neuralese_data.tinker_natlang import (
        TINKER_FREE_MODEL,
        load_tinker_api_key,
        load_tinker_renderer_and_tokenizer,
    )
    from scripts.neuralese_data.tinker_rl_loop import TinkerSamplingProxy

    if out_dir.exists() and args.clean:
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    tasks_path = Path(args.tasks)
    raw_tasks = [line for line in tasks_path.read_text(encoding='utf-8').splitlines() if line.strip()]
    if args.max_tasks > 0:
        raw_tasks = raw_tasks[: args.max_tasks]
    cases_path = out_dir / 'cases.jsonl'
    cases_path.write_text('\n'.join(raw_tasks) + '\n', encoding='utf-8')

    from tinker_natlang import await_tinker_future
    api_key = load_tinker_api_key(args.key_file)
    service_client = tinker.ServiceClient(api_key=api_key)
    renderer, tokenizer = load_tinker_renderer_and_tokenizer(service_client, args.base_model)
    temp_sampler_path: str | None = None
    effective_sampler_path: str | None = args.sampler_path
    if args.state_path:
        tc_or_fut = service_client.create_training_client_from_state(args.state_path)
        tc = await_tinker_future(tc_or_fut, timeout_s=180.0, op_name='create_training_client_from_state')
        temp_sampler_path = await_tinker_future(
            tc.save_weights_for_sampler(f'eval-held-{int(time.time())}'),
            timeout_s=180.0,
            op_name='save_weights_for_sampler',
        ).path
        effective_sampler_path = temp_sampler_path
        sampling_client = service_client.create_sampling_client(model_path=effective_sampler_path)
        model_label = args.model_label or args.state_path
    elif args.sampler_path:
        sampling_client = service_client.create_sampling_client(model_path=args.sampler_path)
        model_label = args.model_label or args.sampler_path
    else:
        sampling_client = service_client.create_sampling_client(base_model=args.base_model)
        model_label = args.model_label or args.base_model

    sampling_client = await_tinker_future(sampling_client, timeout_s=120.0, op_name='create_sampling_client')

    def _refresh_eval_sampling_client():
        fresh_sc = tinker.ServiceClient(api_key=api_key)
        if effective_sampler_path:
            created = fresh_sc.create_sampling_client(model_path=effective_sampler_path)
        else:
            created = fresh_sc.create_sampling_client(base_model=args.base_model)
        return await_tinker_future(created, timeout_s=60.0, op_name='refresh_eval_sampling_client')

    proxy = TinkerSamplingProxy(
        sampling_client,
        renderer,
        tokenizer,
        model_label=model_label,
        default_temperature=float(args.temperature),
        default_top_p=float(args.top_p),
        default_max_tokens=int(args.max_tokens),
        sample_timeout_s=float(args.sample_timeout_s),
        score_decisions=True,
        refresh_client_fn=_refresh_eval_sampling_client,
    )
    proxy.start()
    t0 = time.monotonic()
    try:
        chat_cfg_path = out_dir / 'chat-config.json'
        chat_cfg_path.write_text(json.dumps({'top_p': float(args.top_p)}) + '\n', encoding='utf-8')

        task_rollouts.prepare(SimpleNamespace(
            cases=cases_path,
            out=out_dir,
            rows=len(raw_tasks),
            offset=0,
            group=max(2, int(args.samples)),
            temperature=float(args.temperature),
            case_seconds=int(args.case_seconds),
            max_model_requests=int(args.max_model_requests),
            max_turns=int(args.max_turns),
            seed_base=int(args.seed_base),
            root_mode='student',
            match_seeds_from=None,
            policy_checkpoint_sha256=None,
        ))
        all_entries = list(read_jsonl(out_dir / 'queue.jsonl'))
        # Keep exactly args.samples per task row (task_rollouts.prepare floors group at 2).
        entries = [e for e in all_entries if int(e.get('sample', 0)) < int(args.samples)]
        (out_dir / 'queue.jsonl').write_text(
            ''.join(json.dumps(e, sort_keys=True) + '\n' for e in entries),
            encoding='utf-8',
        )

        sub_env = {**os.environ, 'NATLANG_MEMETIC_PYTHON': sys.executable}

        def _run_one(entry: dict[str, Any]) -> tuple[str, int]:
            ekey = str(entry['key'])
            ep_key = f'held_{ekey}'
            proxy.configure_episode(ep_key, delegate_children=False)
            e = dict(entry)
            e.update(prompt_rendering='full', context_tokens=60000, request_retries=1)
            qfile = out_dir / f'{ekey}.queue.jsonl'
            jfile = out_dir / f'{ekey}.journal.jsonl'
            lfile = out_dir / f'{ekey}.log'
            qfile.write_text(json.dumps(e, sort_keys=True) + '\n', encoding='utf-8')
            cmd = [
                sys.executable,
                str(REPO / 'scripts' / 'run_bonsai_queue.py'),
                str(qfile),
                str(jfile),
                '--runtime', str(REPO / 'ts-host'),
                '--model-concurrency', '1',
                '--server', f'http://127.0.0.1:{proxy.port}',
                '--chat-completions-url', proxy.episode_url(ep_key),
                '--model-id', model_label,
                '--chat-request-config', str(chat_cfg_path),
            ]
            with lfile.open('w', encoding='utf-8') as log_fh:
                proc = subprocess.run(
                    cmd,
                    cwd=str(REPO),
                    env=sub_env,
                    stdout=log_fh,
                    stderr=subprocess.STDOUT,
                    timeout=int(args.case_seconds) + 120,
                )
            proxy.pop_episode_captures(ep_key)
            return ekey, int(proc.returncode)

        completed = 0
        with ThreadPoolExecutor(max_workers=max(1, int(args.max_workers))) as pool:
            futs = [pool.submit(_run_one, e) for e in entries]
            for f in as_completed(futs):
                completed += 1
                try:
                    ekey, rc = f.result()
                except Exception as exc:
                    ekey, rc = 'error', -1
                    print(json.dumps({'event': 'held_eval_error', 'error': str(exc)}), flush=True)
                if completed % 4 == 0 or completed == len(entries):
                    print(
                        json.dumps({
                            'event': 'held_eval_progress',
                            'completed': completed,
                            'total': len(entries),
                            'last_key': ekey,
                            'last_rc': rc,
                            'elapsed_s': round(time.monotonic() - t0, 1),
                        }),
                        flush=True,
                    )

        with (out_dir / 'journal.jsonl').open('w', encoding='utf-8') as merged:
            for jf in sorted(out_dir.glob('*.journal.jsonl')):
                if jf.name != 'journal.jsonl':
                    merged.write(jf.read_text(encoding='utf-8'))

        task_rollouts.score(out_dir, out_dir / 'rollouts.jsonl', neuralese_bonus=0.0, efficiency_weight=0.0)
        scored = list(read_jsonl(out_dir / 'rollouts.jsonl')) if (out_dir / 'rollouts.jsonl').exists() else []
    finally:
        proxy.stop()
        if temp_sampler_path:
            try:
                rc = tinker.RestClient(api_key=api_key)
                fut = rc.delete_checkpoint_from_tinker_path(temp_sampler_path)
                if hasattr(fut, 'result'):
                    fut.result()
            except Exception as exc:
                print(json.dumps({'event': 'temp_sampler_cleanup_warning', 'path': temp_sampler_path, 'error': str(exc)}), flush=True)

    summary = summarize_scored_rollouts(
        scored,
        expected_episodes=len(entries),
        suite=args.suite,
        suite_description=args.suite_description,
        model_label=model_label,
        sampler_path=args.state_path or effective_sampler_path,
        elapsed_s=time.monotonic() - t0,
    )
    summary['evidence'] = paired_evidence(args, cases_path, scored)
    summary_path = out_dir / 'eval_summary.json'
    summary_path.write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    print(json.dumps({'event': 'held_eval_done', 'summary_path': str(summary_path), **summary}, indent=2), flush=True)
    return summary


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description='Matched held-out NatLang evaluation for Inkling-2-Mini on Tinker.')
    p.add_argument('--tasks', required=True, help='Held-out task JSONL')
    p.add_argument('--out-dir', required=True, help='Output directory for journals, rollouts, and eval_summary.json')
    p.add_argument('--key-file', required=True, help='Tinker API key file')
    p.add_argument('--base-model', default='thinkingmachines/Inkling-2-Mini:peft:65536:free')
    p.add_argument('--sampler-path', default=None, help='Tinker sampler_weights path (omit for base model)')
    p.add_argument('--state-path', default=None, help='Tinker training state path (creates & cleans up a dedicated eval sampler)')
    p.add_argument('--model-label', default=None)
    p.add_argument('--suite', default='held-v3-stratified-24x2')
    p.add_argument('--suite-description', default='Stratified 24-task held-v3 NatLang split × 2 matched seeds (48 episodes)')
    p.add_argument('--samples', type=int, default=2)
    p.add_argument('--max-tasks', type=int, default=0)
    p.add_argument('--max-workers', type=int, default=4)
    p.add_argument('--temperature', type=float, default=0.6)
    p.add_argument('--top-p', type=float, default=0.95)
    p.add_argument('--max-tokens', type=int, default=8192)
    p.add_argument('--case-seconds', type=int, default=240)
    p.add_argument('--max-model-requests', type=int, default=40)
    p.add_argument('--max-turns', type=int, default=40)
    p.add_argument('--seed-base', type=int, default=1000)
    p.add_argument('--sample-timeout-s', type=float, default=120.0)
    p.add_argument('--clean', action='store_true')
    p.add_argument('--score-only', action='store_true', help='Summarize an existing rollouts.jsonl without re-running')
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    run_held_eval(args)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
