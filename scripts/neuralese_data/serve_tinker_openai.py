#!/usr/bin/env python3
"""Standalone local OpenAI-compatible HTTP proxy backed by free Tinker inference.

Reuses ``TinkerSamplingProxy`` from ``tinker_rl_loop.py`` so ``natlang``, ``natlang evolve``,
and any OpenAI-compatible client can run our trained Inkling checkpoints on Tinker with full
tool-calling, thinking, decision scoring, and optional exact token-ID RL capture (``exact_ids``).
"""
from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import threading
from pathlib import Path
from typing import Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for extra in (REPO_ROOT / 'training' / 'neuralese', REPO_ROOT / 'scripts' / 'neuralese_data', REPO_ROOT):
    s = str(extra)
    if s not in sys.path:
        sys.path.insert(0, s)

from score_decision_teacher import load_tinker_api_key, load_tinker_renderer_and_tokenizer
from tinker_natlang import TINKER_FREE_MODEL, await_tinker_future, close_tinker_client
from tinker_rl_loop import TinkerSamplingProxy


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description='Serve a Tinker sampler checkpoint over a local OpenAI-compatible API.')
    ap.add_argument('--sampler-path', default=None, help='Optional tinker://.../sampler_weights/... path (default: base model)')
    ap.add_argument('--base-model', default=TINKER_FREE_MODEL, help='Base Tinker model name for renderer/tokenizer selection')
    ap.add_argument('--model-label', default=None, help='OpenAI model id reported by /v1/models and responses')
    ap.add_argument('--host', default='127.0.0.1', help='Bind host (default 127.0.0.1)')
    ap.add_argument('--port', type=int, default=18710, help='Bind port (default 18710)')
    ap.add_argument('--temperature', type=float, default=0.3, help='Default sampling temperature when request omits it')
    ap.add_argument('--top-p', type=float, default=0.95, help='Default nucleus sampling top_p when request omits it (default: 0.95 to curb repetition loops)')
    ap.add_argument('--max-tokens', type=int, default=8192, help='Default max completion tokens')
    ap.add_argument('--max-prompt-tokens', type=int, default=56000, help='Max prompt tokens before rejecting')
    ap.add_argument('--sample-timeout-s', type=float, default=120.0, help='Per-request Tinker sample timeout in seconds')
    ap.add_argument('--key-file', default=None, help='Optional Tinker API key file (default: TINKER_API_KEY env or ~/tinker)')
    ap.add_argument('--native-state-endpoint', default=None, help='Optional local native-state server to forward Neuralese requests to')
    return ap.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    import tinker

    args = parse_args(argv)
    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    sc_lock = threading.Lock()
    active_sc: dict[str, object | None] = {'client': None}

    def _create_sampling_client() -> object:
        fresh_sc = tinker.ServiceClient()
        try:
            if args.sampler_path:
                created_client = fresh_sc.create_sampling_client(model_path=args.sampler_path)
            else:
                created_client = fresh_sc.create_sampling_client(base_model=args.base_model)
            client = await_tinker_future(created_client, timeout_s=60.0, op_name='create_sampling_client')
        except Exception:
            close_tinker_client(fresh_sc, status='errored', detail='sampling client creation failed')
            raise
        with sc_lock:
            old_sc = active_sc['client']
            active_sc['client'] = fresh_sc
        if old_sc is not None and old_sc is not fresh_sc:
            close_tinker_client(old_sc, status='interrupted', detail='sampling client refreshed')
        return client

    sampling_client = _create_sampling_client()
    renderer, tokenizer = load_tinker_renderer_and_tokenizer(sampling_client, args.base_model)
    label = args.model_label or (args.sampler_path.rsplit('/', 1)[-1] if args.sampler_path else args.base_model)
    proxy = TinkerSamplingProxy(
        sampling_client,
        renderer,
        tokenizer,
        model_label=label,
        default_temperature=float(args.temperature),
        default_top_p=float(args.top_p),
        default_max_tokens=int(args.max_tokens),
        max_prompt_tokens=int(args.max_prompt_tokens),
        sample_timeout_s=float(args.sample_timeout_s),
        native_state_endpoint=args.native_state_endpoint,
        record_captures=False,
        refresh_client_fn=_create_sampling_client,
    )
    bound_port = proxy.start(host=args.host, port=int(args.port))
    stop_event = threading.Event()

    def _stop(_signum: int, _frame: object) -> None:
        stop_event.set()

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)

    print(
        json.dumps(
            {
                'event': 'tinker_openai_proxy_ready',
                'endpoint': f'http://{args.host}:{bound_port}',
                'model': label,
                'sampler_path': args.sampler_path,
                'base_model': args.base_model,
            },
            sort_keys=True,
        ),
        flush=True,
    )
    try:
        while not stop_event.is_set():
            stop_event.wait(1.0)
    finally:
        proxy.stop()
        with sc_lock:
            sc_to_close = active_sc['client']
            active_sc['client'] = None
        close_tinker_client(sc_to_close, status='success', detail='proxy shutdown')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
