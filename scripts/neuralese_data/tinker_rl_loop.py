#!/usr/bin/env python3
"""Live online GRPO / GSPO RL loop on Thinking Machines Tinker ($0.00 free tier) over real Natlang tasks.

Bridges Natlang's real ``ts-host`` / ``task_rollouts`` / exact-oracle harness to Tinker's native
``SamplingClient.sample`` via a lightweight local ``127.0.0.1`` OpenAI-compatible proxy so every model turn captures
100% exact ``(prompt_ids, completion_ids, sampling_logprobs)`` for Tinker's ``importance_sampling`` / ``gspo`` loss:
  1. Per-episode URL path ``/ep/<episode_key>/v1/chat/completions`` isolates concurrent rollouts cleanly.
  2. Timed-out / truncated episodes ALWAYS score ``reward = 0.0`` (never dropped from advantage groups).
  3. Every scored episode (even mid-training!) is archived via ``TrajectoryRecorder`` in ``natlang.rollout/1`` format
     so ``LFM3-1.7B`` Expert Iteration / SFT and ``SleepInbox`` can train on Inkling's verified trajectories.
  4. Rolling checkpoint pruning (``--keep-checkpoints 1``) keeps free-tier Tinker storage bounded automatically.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import random
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
from typing import Any, Mapping, Sequence
import uuid

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.rl.tinker_rubrics import RubricScore, TrajectoryRecorder  # noqa: E402
from score_decision_teacher import (  # noqa: E402
    TINKER_FREE_MODEL,
    load_tinker_api_key,
    load_tinker_renderer_and_tokenizer,
)
from tinker_natlang import (  # noqa: E402
    DEFAULT_MAX_SEQ_LEN,
    TINKER_OAI_BASE_URL,
    _git_commit,
    _normalize_message_for_renderer,
    _prune_old_checkpoints,
    build_grpo_datums,
    load_held_exclusions,
    row_is_held,
)


# --------------------------------------------------------------------------- Local OpenAI -> Tinker Sampling Proxy


def render_oai_request_to_inkling(
    messages: Sequence[Mapping[str, Any]],
    tools: Sequence[Mapping[str, Any]] | None,
    renderer: Any,
) -> tuple[Any, list[int], Any]:
    """Render an OpenAI chat-completions request using ``tml_renderers`` ``Inkling2`` -> ``(ModelInput, ids, parser)``."""
    from tml_renderers import chat as tr_chat, tinker as tr_tinker

    norm_msgs = [_normalize_message_for_renderer(m) for m in messages]
    ml = tr_chat.MessageList.from_openai_chat_dicts(norm_msgs, tools=list(tools) if tools else None)
    spans, parser = renderer.render_for_completion(ml)
    mi = tr_tinker.token_spans_to_tinker_model_input(spans)
    ids = [int(t) for ch in mi.chunks for t in ch.tokens]
    return mi, ids, parser


def parse_inkling_tokens_to_oai_message(
    comp_tokens: Sequence[int],
    parser: Any,
    tokenizer: Any,
) -> dict[str, Any]:
    """Parse sampled Inkling token IDs back into an OpenAI-compatible assistant message dict."""
    from tml_renderers import chat as tr_chat

    try:
        parsed = parser.parse_tokens([int(t) for t in comp_tokens])
        oai_list = tr_chat.MessageList.from_messages(parsed.messages).to_openai_chat_dicts()
        if oai_list:
            # Merge multiple Inkling channel blocks (e.g. thinking + text/tool_calls) into one OpenAI assistant message.
            merged: dict[str, Any] = {'role': 'assistant', 'content': None}
            content_parts: list[str] = []
            reasoning_parts: list[str] = []
            tool_calls: list[dict[str, Any]] = []
            for item in oai_list:
                if item.get('reasoning_content'):
                    reasoning_parts.append(str(item['reasoning_content']))
                if item.get('content'):
                    content_parts.append(str(item['content']))
                if item.get('tool_calls'):
                    tool_calls.extend(item['tool_calls'])
            if reasoning_parts:
                merged['reasoning_content'] = '\n'.join(reasoning_parts)
            if content_parts:
                merged['content'] = '\n'.join(content_parts)
            if tool_calls:
                merged['tool_calls'] = tool_calls
            return merged
    except Exception:
        pass
    text = tokenizer.decode([int(t) for t in comp_tokens]) if hasattr(tokenizer, 'decode') else ''
    return {'role': 'assistant', 'content': text}


class TinkerSamplingProxy:
    """Thread-safe local ``127.0.0.1`` OpenAI chat proxy recording exact Tinker token IDs & logprobs per episode."""

    def __init__(
        self,
        sampling_client: Any,
        renderer: Any,
        tokenizer: Any,
        *,
        model_label: str = TINKER_FREE_MODEL,
        default_temperature: float = 1.0,
        default_top_p: float = 0.95,
        default_max_tokens: int = 8192,
        max_prompt_tokens: int = 56000,
    ) -> None:
        self._lock = threading.Lock()
        self._sampling_client = sampling_client
        self.renderer = renderer
        self.tokenizer = tokenizer
        self.model_label = str(model_label)
        self.default_temperature = float(default_temperature)
        self.default_top_p = float(default_top_p)
        self.default_max_tokens = int(default_max_tokens)
        self.max_prompt_tokens = int(max_prompt_tokens)
        self._captures: dict[str, list[dict[str, Any]]] = {}
        self._server: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self.port: int = 0

    def set_sampling_client(self, sampling_client: Any, *, model_label: str | None = None) -> None:
        with self._lock:
            self._sampling_client = sampling_client
            if model_label is not None:
                self.model_label = str(model_label)

    def get_sampling_client(self) -> tuple[Any, str]:
        with self._lock:
            return self._sampling_client, self.model_label

    def pop_captures(self, episode_key: str) -> list[dict[str, Any]]:
        with self._lock:
            return self._captures.pop(episode_key, [])

    def clear_captures(self, episode_key: str) -> None:
        with self._lock:
            self._captures.pop(episode_key, None)

    def _handle_chat_completion(self, episode_key: str, body: dict[str, Any]) -> dict[str, Any]:
        import tinker

        messages = body.get('messages') or []
        tools = body.get('tools') or None
        temperature = float(body.get('temperature', self.default_temperature))
        top_p = float(body.get('top_p', self.default_top_p))
        max_tokens = int(body.get('max_tokens') or body.get('max_completion_tokens') or self.default_max_tokens)
        seed = body.get('seed')

        mi, prompt_ids, parser = render_oai_request_to_inkling(messages, tools, self.renderer)
        if len(prompt_ids) > self.max_prompt_tokens:
            raise ValueError(f'Prompt length {len(prompt_ids)} exceeds max_prompt_tokens {self.max_prompt_tokens}')
        avail = max(64, DEFAULT_MAX_SEQ_LEN - len(prompt_ids))
        eff_max_tokens = min(max_tokens, avail)

        stop_ids = list(self.renderer.stop()) if hasattr(self.renderer, 'stop') else None
        sampling_params = tinker.types.SamplingParams(
            max_tokens=eff_max_tokens,
            temperature=temperature,
            top_p=top_p,
            seed=None if seed is None else int(seed),
            stop=stop_ids,
        )
        client, model_label = self.get_sampling_client()
        resp = client.sample(mi, num_samples=1, sampling_params=sampling_params).result()
        seq = resp.sequences[0]
        comp_tokens = [int(t) for t in seq.tokens]
        comp_logprobs = [float(lp) for lp in (seq.logprobs or [0.0] * len(comp_tokens))]
        if len(comp_logprobs) != len(comp_tokens):
            raise RuntimeError(f'Mismatched logprobs len {len(comp_logprobs)} != tokens len {len(comp_tokens)}')

        assistant_msg = parse_inkling_tokens_to_oai_message(comp_tokens, parser, self.tokenizer)
        finish_reason = 'tool_calls' if assistant_msg.get('tool_calls') else (
            'length' if len(comp_tokens) >= eff_max_tokens else 'stop'
        )
        turn_rec = {
            'prompt_ids': prompt_ids,
            'completion_ids': comp_tokens,
            'sampling_logprobs': comp_logprobs,
            'messages': messages,
            'tools': tools,
            'assistant_message': assistant_msg,
            'truncated': finish_reason == 'length',
        }
        with self._lock:
            self._captures.setdefault(episode_key, []).append(turn_rec)

        return {
            'id': f'chatcmpl-tinker-{uuid.uuid4().hex[:12]}',
            'object': 'chat.completion',
            'created': int(time.time()),
            'model': model_label,
            'choices': [
                {
                    'index': 0,
                    'message': assistant_msg,
                    'finish_reason': finish_reason,
                }
            ],
            'usage': {
                'prompt_tokens': len(prompt_ids),
                'completion_tokens': len(comp_tokens),
                'total_tokens': len(prompt_ids) + len(comp_tokens),
            },
        }

    def start(self) -> int:
        proxy = self

        class _Handler(BaseHTTPRequestHandler):
            def log_message(self, fmt: str, *args: Any) -> None:
                return

            def do_POST(self) -> None:  # noqa: N802
                try:
                    length = int(self.headers.get('Content-Length') or '0')
                    raw = self.rfile.read(length)
                    body = json.loads(raw.decode('utf-8'))
                    # Path: /ep/<episode_key>/v1/chat/completions or /v1/chat/completions
                    parts = [p for p in self.path.split('?')[0].split('/') if p]
                    if len(parts) >= 2 and parts[0] == 'ep':
                        ep_key = parts[1]
                    else:
                        ep_key = 'default'
                    resp = proxy._handle_chat_completion(ep_key, body)
                    payload = json.dumps(resp, ensure_ascii=False).encode('utf-8')
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/json')
                    self.send_header('Content-Length', str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                except (BrokenPipeError, ConnectionResetError):
                    return
                except Exception as exc:
                    err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_error'}}).encode('utf-8')
                    try:
                        self.send_response(500)
                        self.send_header('Content-Type', 'application/json')
                        self.send_header('Content-Length', str(len(err)))
                        self.end_headers()
                        self.wfile.write(err)
                    except (BrokenPipeError, ConnectionResetError):
                        return

        self._server = ThreadingHTTPServer(('127.0.0.1', 0), _Handler)
        self.port = int(self._server.server_address[1])
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()
        return self.port

    def stop(self) -> None:
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None

    def episode_url(self, episode_key: str) -> str:
        return f'http://127.0.0.1:{self.port}/ep/{episode_key}/v1/chat/completions'


# --------------------------------------------------------------------------- Real Natlang Task Execution


def load_rl_task_queue(
    *,
    student_rates_path: str | None = None,
    held_manifest: str | None = None,
    seed: int = 42,
    pool: Sequence[str] | None = None,
    prioritize_hard: bool = True,
) -> tuple[list[dict[str, Any]], frozenset[str]]:
    """Load real Natlang ``grpo-pool`` tasks (fail-closed held-v3 excluded), prioritizing hard/in-band tasks."""
    import grpo as grpo_mod

    excluded = load_held_exclusions(held_manifest, allow_unverified=False)
    args_stub = SimpleNamespace(
        pool=list(pool) if pool else grpo_mod.default_pools(),
        held_manifest=held_manifest or grpo_mod.default_held(),
        exclude_manifest=[],
        exclude_ids=[],
        no_default_errata=False,
        task_ids=None,
        exclude_family_regex=None,
        errata=None,
        include_unqualified=False,
        seed=int(seed),
        explore_order='family',
    )
    loaded_tasks, _excluded_count = grpo_mod.load_tasks(args_stub)
    tasks = [r for r in loaded_tasks if not row_is_held(r, excluded)]
    rates: dict[str, Any] = {}
    if student_rates_path and Path(student_rates_path).is_file():
        rates = json.loads(Path(student_rates_path).read_text(encoding='utf-8'))

    rng = random.Random(int(seed))
    rng.shuffle(tasks)
    if prioritize_hard and rates:
        def _tier(row: Mapping[str, Any]) -> int:
            r = rates.get(row.get('id'))
            if not r or not r.get('scored'):
                return 2  # unmeasured
            p = float(r.get('successes', 0)) / float(r['scored'])
            if 0.0 < p < 0.9:
                return 0  # student pass band (highest immediate spread!)
            if p == 0.0:
                return 1  # LFM3 0% hard tasks (Inkling pass band!)
            return 3  # already solved >= 90% by LFM3
        tasks.sort(key=_tier)
    return tasks, excluded


def extract_rollout_score(
    scored_row: Mapping[str, Any] | None,
    *,
    any_truncated: bool = False,
    reward_mode: str = 'bounded-graded',
    max_partial_credit: float = 0.4,
) -> tuple[str, float, bool, bool]:
    """Parse ``task_rollouts.score`` row into ``(outcome, eff_reward, passed, timed_out)``."""
    sc = scored_row or {}
    outcome = str(sc.get('outcome') or 'missing')
    timed_out = bool(
        sc.get('timed_out')
        or sc.get('unscored')
        or outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded', 'missing')
    )
    raw_r = sc.get('reward')
    if isinstance(raw_r, Mapping):
        quality = float(raw_r.get('quality') or 0.0)
        graded = float(raw_r.get('graded') or quality)
    elif raw_r is None:
        quality = 1.0 if outcome == 'task_success' else 0.0
        graded = quality
    else:
        quality = float(raw_r)
        graded = quality

    if timed_out or any_truncated:
        return outcome, 0.0, False, True
    passed = quality >= 1.0 or outcome == 'task_success'
    if passed:
        return outcome, 1.0, True, False
    if reward_mode == 'bounded-graded':
        return outcome, min(float(max_partial_credit), max(0.0, graded)), False, False
    return outcome, 0.0, False, False


def run_task_group(
    task_row: Mapping[str, Any],
    *,
    group_id: str,
    group_size: int,
    work_dir: Path,
    proxy: TinkerSamplingProxy,
    step: int,
    case_seconds: int = 600,
    max_model_requests: int = 40,
    max_turns: int = 40,
    temperature: float = 1.0,
    top_p: float = 0.95,
    seed_base: int = 1000,
    max_workers: int = 4,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Run ``group_size`` real Natlang episodes for one task through ``task_rollouts`` + ``TinkerSamplingProxy``.

    Returns ``(grpo_turn_rows, scored_episode_records)``. Timed-out/truncated episodes are ALWAYS scored ``0.0``.
    """
    from natlang_neuralese.common.jsonio import read_jsonl
    from natlang_neuralese.rl import task_rollouts

    gdir = work_dir / 'groups' / group_id
    gdir.mkdir(parents=True, exist_ok=True)
    (gdir / 'cases.jsonl').write_text(json.dumps(dict(task_row)) + '\n', encoding='utf-8')
    task_rollouts.prepare(SimpleNamespace(
        cases=gdir / 'cases.jsonl',
        out=gdir,
        rows=1,
        offset=0,
        group=max(2, int(group_size)),
        temperature=float(temperature),
        case_seconds=int(case_seconds),
        max_model_requests=int(max_model_requests),
        max_turns=int(max_turns),
        seed_base=int(seed_base),
        root_mode='student',
        match_seeds_from=None,
        policy_checkpoint_sha256=None,
    ))
    entries = list(read_jsonl(gdir / 'queue.jsonl'))[:int(group_size)]
    (gdir / 'queue.jsonl').write_text(''.join(json.dumps(e, sort_keys=True) + '\n' for e in entries), encoding='utf-8')
    chat_cfg_path = gdir / 'chat-config.json'
    chat_cfg_path.write_text(json.dumps({'top_p': float(top_p)}) + '\n', encoding='utf-8')

    def _run_one(entry: dict[str, Any]) -> tuple[str, int]:
        ep_key = f"{group_id}_{entry['key']}"
        proxy.clear_captures(ep_key)
        entry = dict(entry)
        entry.update(prompt_rendering='full', context_tokens=60000, request_retries=2)
        qfile = gdir / f"{entry['key']}.queue.jsonl"
        jfile = gdir / f"{entry['key']}.journal.jsonl"
        lfile = gdir / f"{entry['key']}.log"
        qfile.write_text(json.dumps(entry, sort_keys=True) + '\n', encoding='utf-8')
        _, model_label = proxy.get_sampling_client()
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
            proc = subprocess.run(cmd, cwd=str(REPO), stdout=log_fh, stderr=subprocess.STDOUT, timeout=case_seconds + 120)
        return entry['key'], int(proc.returncode)

    with ThreadPoolExecutor(max_workers=max(1, min(int(max_workers), len(entries)))) as pool:
        futs = [pool.submit(_run_one, e) for e in entries]
        for f in as_completed(futs):
            try:
                f.result()
            except Exception:
                pass

    with (gdir / 'journal.jsonl').open('w', encoding='utf-8') as merged:
        for jf in sorted(gdir.glob('*.journal.jsonl')):
            if jf.name != 'journal.jsonl':
                merged.write(jf.read_text(encoding='utf-8'))

    task_rollouts.score(gdir, gdir / 'rollouts.jsonl', neuralese_bonus=0.0, efficiency_weight=0.0)
    scored_rows = list(read_jsonl(gdir / 'rollouts.jsonl')) if (gdir / 'rollouts.jsonl').exists() else []
    by_sample = {int(r['sample']): r for r in scored_rows if r.get('sample') is not None}

    grpo_turns: list[dict[str, Any]] = []
    episodes_out: list[dict[str, Any]] = []
    task_id = str(task_row.get('id') or '')
    source_groups = task_row.get('source_groups')

    for idx_e, entry in enumerate(entries):
        ekey = str(entry['key'])
        sample_idx = int(entry.get('sample', idx_e))
        ep_key = f'{group_id}_{ekey}'
        turns = proxy.pop_captures(ep_key)
        sc = by_sample.get(sample_idx)
        any_trunc = any(bool(t.get('truncated')) for t in turns)
        outcome, eff_reward, passed, is_to = extract_rollout_score(sc, any_truncated=any_trunc)

        episodes_out.append({
            'task_id': task_id,
            'source_groups': source_groups,
            'group_id': group_id,
            'episode_key': ekey,
            'outcome': outcome,
            'reward': eff_reward,
            'passed': passed,
            'timed_out': is_to,
            'turns': [
                {'messages': t['messages'], 'tools': t['tools'], 'target': t['assistant_message']}
                for t in turns
            ],
        })
        for t in turns:
            grpo_turns.append({
                'task_id': task_id,
                'source_groups': source_groups,
                'group_id': group_id,
                'episode_id': ep_key,
                'prompt_ids': t['prompt_ids'],
                'completion_ids': t['completion_ids'],
                'sampling_logprobs': t['sampling_logprobs'],
                'reward': eff_reward,
                'timed_out': is_to,
                'truncated': any_trunc,
            })

    return grpo_turns, episodes_out


# --------------------------------------------------------------------------- Main Online RL Loop


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description='Live online GRPO/GSPO on Tinker Inkling-2-Mini over real Natlang tasks.')
    p.add_argument('--work', required=True, help='Output directory for RL logs, checkpoints, and recorded trajectories')
    p.add_argument('--base-model', default=TINKER_FREE_MODEL)
    p.add_argument('--resume-state', default=None, help='Tinker state path to start/resume from (e.g. sft-step-000250)')
    p.add_argument('--key-file', default=None)
    p.add_argument('--student-rates', default=None, help='Optional LFM3 tasks.rates.json to prioritize hard/in-band tasks')
    p.add_argument('--held-manifest', default=None)
    p.add_argument('--loss-fn', default='importance_sampling',
                   choices=('importance_sampling', 'gspo', 'ppo', 'cispo', 'stable_reinforce'))
    p.add_argument('--lora-rank', type=int, default=64)
    p.add_argument('--lr', type=float, default=1e-5)
    p.add_argument('--grad-clip-norm', type=float, default=1.0)
    p.add_argument('--group-size', type=int, default=4, help='Episodes sampled per task per step (default 4)')
    p.add_argument('--tasks-per-step', type=int, default=4, help='Tasks rolled out per GRPO step (default 4)')
    p.add_argument('--max-workers', type=int, default=8, help='Concurrent local Natlang episode workers')
    p.add_argument('--max-steps', type=int, default=50)
    p.add_argument('--start-step', type=int, default=0)
    p.add_argument('--save-state-every', type=int, default=5)
    p.add_argument('--keep-checkpoints', type=int, default=1)
    p.add_argument('--prune-resume-state', action='store_true', default=False)
    p.add_argument('--case-seconds', type=int, default=420)
    p.add_argument('--max-model-requests', type=int, default=30)
    p.add_argument('--temperature', type=float, default=1.0)
    p.add_argument('--top-p', type=float, default=0.95)
    p.add_argument('--max-tokens-per-call', type=int, default=4096)
    p.add_argument('--seed', type=int, default=101)
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    import tinker

    args = parse_args(argv)
    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    log_path = work / 'rl-train.jsonl'
    latest_path = work / 'latest.json'

    tasks, excluded = load_rl_task_queue(
        student_rates_path=args.student_rates,
        held_manifest=args.held_manifest,
        seed=int(args.seed),
    )
    if not tasks:
        raise RuntimeError('No eligible non-held tasks found in grpo-pool')

    sc = tinker.ServiceClient()
    rc = tinker.RestClient()
    if args.resume_state:
        tc = sc.create_training_client_from_state_with_optimizer(args.resume_state).result()
    else:
        tc = sc.create_lora_training_client(
            base_model=args.base_model,
            rank=int(args.lora_rank),
            seed=int(args.seed),
            train_attn=True,
            train_mlp=True,
            train_unembed=True,
            user_metadata={'project': 'natlang', 'mode': 'online_grpo', 'commit': _git_commit()},
        ).result()

    renderer, tokenizer = load_tinker_renderer_and_tokenizer(tc, args.base_model)
    init_sampler_path = tc.save_weights_for_sampler(f'rl-init-step-{int(args.start_step):06d}').result().path
    sampling_client = sc.create_sampling_client(model_path=init_sampler_path).result()
    saved_samplers: list[str] = [init_sampler_path]
    saved_states: list[str] = [args.resume_state] if (args.resume_state and args.prune_resume_state) else []
    cur_sampler_path = init_sampler_path
    cur_state_path = args.resume_state

    proxy = TinkerSamplingProxy(
        sampling_client,
        renderer,
        tokenizer,
        model_label=init_sampler_path,
        default_temperature=float(args.temperature),
        default_top_p=float(args.top_p),
        default_max_tokens=int(args.max_tokens_per_call),
    )
    proxy.start()
    recorder = TrajectoryRecorder(
        work / 'recorded-rollouts.jsonl',
        excluded_ids=excluded,
        model_id=args.base_model,
        provider='tinker',
    )

    step = int(args.start_step)
    last_updated_step = step
    last_state_step = step
    cursor = 0
    t0 = time.monotonic()

    try:
        while step < int(args.start_step) + int(args.max_steps):
            step += 1
            st0 = time.monotonic()
            step_tasks = [tasks[(cursor + i) % len(tasks)] for i in range(int(args.tasks_per_step))]
            cursor = (cursor + int(args.tasks_per_step)) % len(tasks)

            all_turns: list[dict[str, Any]] = []
            all_eps: list[dict[str, Any]] = []

            def _do_group(idx_task: tuple[int, dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
                idx, trow = idx_task
                gid = f's{step:04d}-t{idx:02d}'
                return run_task_group(
                    trow,
                    group_id=gid,
                    group_size=int(args.group_size),
                    work_dir=work,
                    proxy=proxy,
                    step=step,
                    case_seconds=int(args.case_seconds),
                    max_model_requests=int(args.max_model_requests),
                    temperature=float(args.temperature),
                    top_p=float(args.top_p),
                    seed_base=int(args.seed) * 1000 + step * 100 + idx * 10,
                    max_workers=max(1, int(args.group_size)),
                )

            task_workers = max(1, min(len(step_tasks), max(1, int(args.max_workers) // max(1, int(args.group_size)))))
            with ThreadPoolExecutor(max_workers=task_workers) as tpool:
                for turns, eps in tpool.map(_do_group, enumerate(step_tasks)):
                    all_turns.extend(turns)
                    all_eps.extend(eps)

            if not all_turns:
                sample_logs = sorted((work / 'groups').glob(f's{step:04d}-*/*.log'))
                preview = sample_logs[0].read_text(encoding='utf-8', errors='replace')[:400] if sample_logs else ''
                raise RuntimeError(f'Zero model turns captured at step {step}; check episode log:\n{preview}')

            # Archive EVERY scored episode (even mid-training!) for LFM3-1.7B SFT/EI & SleepInbox.
            for ep in all_eps:
                sc_obj = RubricScore(
                    family='natlang_grpo',
                    reward=float(ep['reward']),
                    passed=bool(ep['passed']),
                    timed_out=bool(ep['timed_out']),
                    components={'reward': float(ep['reward'])},
                )
                recorder.record_episode(
                    task_id=ep['task_id'],
                    turns=ep['turns'],
                    score=sc_obj,
                    step=step,
                    checkpoint_path=cur_sampler_path,
                    source_groups=ep.get('source_groups'),
                    metadata={'group_id': ep['group_id'], 'outcome': ep['outcome']},
                )

            datums, stats = build_grpo_datums(
                all_turns,
                excluded=excluded,
                max_seq_len=DEFAULT_MAX_SEQ_LEN,
                score_timed_out_zero=True,
                loss_fn=str(args.loss_fn),
                tinker_mod=tinker,
            )

            fb_metrics: dict[str, Any] = {}
            updated = False
            if datums:
                fb_fut = tc.forward_backward(datums, loss_fn=args.loss_fn)
                opt_fut = tc.optim_step(
                    tinker.AdamParams(learning_rate=float(args.lr), grad_clip_norm=float(args.grad_clip_norm))
                )
                fb = fb_fut.result()
                opt_fut.result()
                fb_metrics = dict(getattr(fb, 'metrics', None) or {})
                updated = True
                last_updated_step = step

                # Refresh on-policy sampler weights and prune superseded sampler checkpoint.
                cur_sampler_path = tc.save_weights_for_sampler(f'rl-step-{step:06d}').result().path
                saved_samplers.append(cur_sampler_path)
                new_client = sc.create_sampling_client(model_path=cur_sampler_path).result()
                proxy.set_sampling_client(new_client, model_label=cur_sampler_path)
                _prune_old_checkpoints(rc, saved_samplers, int(args.keep_checkpoints))

                if int(args.save_state_every) > 0 and step % int(args.save_state_every) == 0:
                    cur_state_path = tc.save_state(f'rl-state-{step:06d}').result().path
                    last_state_step = step
                    saved_states.append(cur_state_path)
                    _prune_old_checkpoints(rc, saved_states, int(args.keep_checkpoints))

            pass_cnt = sum(1 for e in all_eps if e['passed'])
            to_cnt = sum(1 for e in all_eps if e['timed_out'])
            rec = {
                'event': 'tinker_online_grpo_step',
                'step': step,
                'updated': updated,
                'loss_fn': args.loss_fn,
                'episodes': len(all_eps),
                'passed': pass_cnt,
                'pass_rate': round(pass_cnt / max(1, len(all_eps)), 4),
                'timed_out': to_cnt,
                'turns_trained': len(datums),
                'groups_with_spread': stats.get('groups_with_spread', 0),
                'recorded_total': recorder.written,
                'sampler_path': cur_sampler_path,
                'state_path': cur_state_path,
                'step_s': round(time.monotonic() - st0, 1),
                'metrics': fb_metrics,
            }
            with log_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(rec, sort_keys=True) + '\n')
            latest_path.write_text(json.dumps({
                'mode': 'online_grpo',
                'base_model': args.base_model,
                'loss_fn': args.loss_fn,
                'step': step,
                'sampler_path': cur_sampler_path,
                'state_path': cur_state_path,
                'oai_base_url': TINKER_OAI_BASE_URL,
                'recorded_rollouts': str(work / 'recorded-rollouts.jsonl'),
                'commit': _git_commit(),
            }, indent=2, sort_keys=True), encoding='utf-8')
            print(json.dumps(rec, sort_keys=True), flush=True)

        if int(args.save_state_every) > 0 and last_updated_step > last_state_step:
            cur_state_path = tc.save_state(f'rl-state-{last_updated_step:06d}').result().path
            last_state_step = last_updated_step
            saved_states.append(cur_state_path)
            _prune_old_checkpoints(rc, saved_states, int(args.keep_checkpoints))
            latest_path.write_text(json.dumps({
                'mode': 'online_grpo',
                'base_model': args.base_model,
                'loss_fn': args.loss_fn,
                'step': step,
                'sampler_path': cur_sampler_path,
                'state_path': cur_state_path,
                'oai_base_url': TINKER_OAI_BASE_URL,
                'recorded_rollouts': str(work / 'recorded-rollouts.jsonl'),
                'commit': _git_commit(),
            }, indent=2, sort_keys=True), encoding='utf-8')
    finally:
        proxy.stop()

    summary = {
        'event': 'tinker_online_grpo_done',
        'steps': step,
        'recorded_episodes': recorder.written,
        'sampler_path': cur_sampler_path,
        'state_path': cur_state_path,
        'elapsed_s': round(time.monotonic() - t0, 1),
    }
    print(json.dumps(summary, sort_keys=True), flush=True)
    return summary


if __name__ == '__main__':
    main()
