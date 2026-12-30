#!/usr/bin/env python3
"""Standalone local OpenAI-compatible HTTP proxy backed by free Tinker inference.

Reuses ``TinkerSamplingProxy`` from ``tinker_rl_loop.py`` so ``natlang``, ``natlang evolve``,
and any OpenAI-compatible client can run our trained Inkling checkpoints on Tinker with full
tool-calling, thinking, decision scoring, optional exact token-ID RL capture (``exact_ids``),
Tier-1 append-only session prefix preservation, and special-token-safe tool-output sanitization.
"""
from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import threading
from pathlib import Path
from typing import Any, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for extra in (REPO_ROOT / 'training' / 'neuralese', REPO_ROOT / 'scripts' / 'neuralese_data', REPO_ROOT):
    s = str(extra)
    if s not in sys.path:
        sys.path.insert(0, s)

from natlang_neuralese.serve.append_only_renderer import (
    AppendOnlySessionRenderer,
    extract_session_id,
    sanitize_messages_for_template,
)
from score_decision_teacher import load_tinker_api_key, load_tinker_renderer_and_tokenizer
from tinker_natlang import TINKER_FREE_MODEL, await_tinker_future, close_tinker_client
from tinker_rl_loop import TinkerSamplingProxy, resolve_sampling_seed


class _AppendOnlyTinkerRenderer:
    """Wraps a ``tml_renderers`` renderer to enforce strict per-session append-only token prefixes."""

    def __init__(self, inner: Any, session_renderer: AppendOnlySessionRenderer, context_local: threading.local) -> None:
        self._inner = inner
        self._session_renderer = session_renderer
        self._context_local = context_local

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)

    @staticmethod
    def _extract_plain_text_ids(spans: Any) -> list[int] | None:
        """Extract flat token IDs when every span is plain text (real ``tml_renderers.chat.TokenSpan`` or mock)."""
        out: list[int] = []
        for sp in spans:
            inner = getattr(sp, 'span', None)
            if inner is not None:
                toks = getattr(inner, 'tokens', None)
                if toks is None:
                    # Non-text span (e.g. image or DMEL): leave untouched.
                    return None
                out.extend(int(t) for t in toks)
            else:
                toks = getattr(sp, 'tokens', None)
                if toks is None:
                    return None
                out.extend(int(t) for t in toks)
        return out

    @staticmethod
    def _rebuild_single_span(first_span: Any, prompt_ids: list[int]) -> list[Any]:
        inner = getattr(first_span, 'span', None)
        if inner is not None:
            return [type(first_span)(span=type(inner)(tokens=list(prompt_ids)))]
        return [type(first_span)(tokens=list(prompt_ids))]

    def render_for_completion(self, message_list: Any) -> tuple[Any, Any]:
        spans, parser = self._inner.render_for_completion(message_list)
        ctx = getattr(self._context_local, 'render_ctx', None)
        if not ctx:
            return spans, parser
        session_id, messages, tools = ctx
        if not session_id:
            return spans, parser
        try:
            original_ids = self._extract_plain_text_ids(spans)
        except Exception:
            return spans, parser
        if not original_ids:
            return spans, parser
        result = self._session_renderer.align_or_extend(
            session_id,
            messages,
            original_ids,
            tools=tools,
        )
        if result.prompt_ids == original_ids:
            return spans, parser
        # Replace token IDs while preserving the span object type expected by token_spans_to_tinker_model_input.
        try:
            rebuilt = self._rebuild_single_span(spans[0], result.prompt_ids)
            return rebuilt, parser
        except Exception:
            return spans, parser


class AppendOnlyTinkerSamplingProxy(TinkerSamplingProxy):
    """``TinkerSamplingProxy`` extended with session-ID pass-through, special-token-safe
    sanitization on untrusted user/tool outputs, and live append-only renderer telemetry."""

    def __init__(self, sampling_client: Any, renderer: Any, tokenizer: Any, *args: Any, max_sessions: int = 4096, **kwargs: Any) -> None:
        self._ctx_local = threading.local()
        self.session_renderer = AppendOnlySessionRenderer(
            tokenizer,
            max_sessions=max_sessions,
            use_chat_template=False,
        )
        wrapped_renderer = _AppendOnlyTinkerRenderer(renderer, self.session_renderer, self._ctx_local)
        super().__init__(sampling_client, wrapped_renderer, tokenizer, *args, **kwargs)

    def _handle_chat_completion(self, episode_key: str, body: dict[str, Any]) -> dict[str, Any]:
        header_session_id = getattr(self._ctx_local, 'http_session_id', None)
        session_id = (
            header_session_id
            or extract_session_id(None, body)
            or (episode_key if episode_key and episode_key != 'default' else None)
        )
        raw_messages = body.get('messages') or []
        sanitized_messages, injection_count = sanitize_messages_for_template(
            raw_messages,
            tokenizer=self.tokenizer,
        )
        if injection_count > 0:
            self.session_renderer.record_sanitized_injections(injection_count)
        sanitized_body = dict(body)
        sanitized_body['messages'] = sanitized_messages
        raw_temp = sanitized_body.get('temperature')
        eff_temperature = float(self.default_temperature if raw_temp is None else raw_temp)
        resolved_seed = resolve_sampling_seed(sanitized_body.get('seed'), eff_temperature)
        if resolved_seed is not None:
            sanitized_body['seed'] = resolved_seed
        if session_id:
            sanitized_body.setdefault('session_id', session_id)
        self._ctx_local.render_ctx = (session_id, sanitized_messages, sanitized_body.get('tools'))
        try:
            return super()._handle_chat_completion(episode_key, sanitized_body)
        finally:
            self._ctx_local.render_ctx = None

    def start(self, host: str = '127.0.0.1', port: int = 0) -> int:
        bound_port = super().start(host=host, port=port)
        server = self._server
        if server is not None:
            base_handler_cls = server.RequestHandlerClass
            proxy_ref = self

            class _SessionAwareHandler(base_handler_cls):  # type: ignore[valid-type,misc]
                def do_GET(self) -> None:  # noqa: N802
                    path_only = self.path.split('?')[0].rstrip('/') or '/'
                    ep_stripped = path_only
                    if ep_stripped.startswith('/ep/'):
                        ep_parts = ep_stripped.split('/', 3)
                        if len(ep_parts) == 4:
                            ep_stripped = '/' + ep_parts[3]
                    if ep_stripped in ('/health', '/v1/health'):
                        _, label = proxy_ref.get_sampling_client()
                        payload = json.dumps(
                            {
                                'status': 'ok',
                                'model': label,
                                'context_length': proxy_ref.max_prompt_tokens,
                                'append_only_renderer': proxy_ref.session_renderer.stats(),
                            },
                            ensure_ascii=False,
                        ).encode('utf-8')
                        self._send_raw(200, 'application/json', payload)
                        return
                    super().do_GET()

                def do_POST(self) -> None:  # noqa: N802
                    proxy_ref._ctx_local.http_session_id = extract_session_id(self.headers, None)
                    try:
                        super().do_POST()
                    finally:
                        proxy_ref._ctx_local.http_session_id = None

            server.RequestHandlerClass = _SessionAwareHandler
        return bound_port


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description='Serve a Tinker sampler checkpoint over a local OpenAI-compatible API.')
    ap.add_argument('--sampler-path', default=None, help='Optional tinker://.../sampler_weights/... path (default: base model)')
    ap.add_argument('--base-model', default=TINKER_FREE_MODEL, help='Base Tinker model name for renderer/tokenizer selection')
    ap.add_argument('--allow-paid-model', action='store_true', help='Explicitly allow non-free Tinker base models (disabled by default to prevent accidental paid API spend)')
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


def validate_tinker_base_model_policy(base_model: str, *, allow_paid_model: bool = False) -> None:
    """Fail-closed guard: block non-free Tinker base models unless ``--allow-paid-model`` is explicitly passed."""
    norm = str(base_model or '').strip()
    if norm and norm != TINKER_FREE_MODEL and not allow_paid_model:
        raise ValueError(
            f'Refusing to serve paid Tinker base model {norm!r} without --allow-paid-model '
            f'(free default is {TINKER_FREE_MODEL!r}; use a local GPU model for free stronger inference).'
        )


def main(argv: Sequence[str] | None = None) -> int:
    import tinker

    args = parse_args(argv)
    validate_tinker_base_model_policy(args.base_model, allow_paid_model=bool(args.allow_paid_model))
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
    proxy = AppendOnlyTinkerSamplingProxy(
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
                'append_only_renderer': proxy.session_renderer.stats(),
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
