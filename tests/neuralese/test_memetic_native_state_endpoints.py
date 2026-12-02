"""CPU unit tests for local native-state server endpoints across memetic_workspace and tinker_rl_loop."""
from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import sys
import threading
from pathlib import Path
import urllib.error
import urllib.request

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
TRAIN_DIR = REPO / 'training' / 'neuralese'
for _p in (str(TRAIN_DIR), str(REPO), str(SCRIPTS_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.rl import memetic_workspace as mw  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402


IDENTITY = {
    'architecture': 'lfm3',
    'checkpoint_sha256': '1' * 64,
    'tokenizer_fingerprint': '2' * 64,
    'embedding_weight_sha256': '3' * 64,
}


def _start_mock_server(handler_cls):
    server = ThreadingHTTPServer(('127.0.0.1', 0), handler_cls)
    server.daemon_threads = True
    port = int(server.server_address[1])
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f'http://127.0.0.1:{port}'


def test_tinker_proxy_forwards_native_state_endpoints_and_tokenizer_routes():
    """TinkerSamplingProxy must reverse-proxy /v1/neuralese/* and tokenizer routes to the local native-state backend."""
    state_id = 'nzs1_' + 'a' * 52
    art_id = 'nnt1_' + 'b' * 52
    store_states: dict[str, bytes] = {state_id: b'NZS-BINARY-PAYLOAD-\x00\xff'}
    store_arts: dict[str, bytes] = {}
    seen: list[tuple[str, str, bytes]] = []

    class _BackendHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def _send(self, code: int, ctype: str, data: bytes):
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):  # noqa: N802
            seen.append(('GET', self.path, b''))
            if self.path == '/v1/neuralese/info':
                info = {
                    'dialects': ['native-state/lfm3'],
                    'capabilities': ['native.text-write', 'native.capture', 'store.native-state'],
                    'native_state': {'enabled': True, 'production': True, **IDENTITY},
                }
                self._send(200, 'application/json', json.dumps(info).encode('utf-8'))
                return
            if self.path.startswith('/v1/neuralese/native-states/'):
                sid = self.path.rsplit('/', 1)[-1]
                if sid in store_states:
                    self._send(200, 'application/octet-stream', store_states[sid])
                else:
                    self._send(404, 'application/json', b'{"error":"not-found"}')
                return
            if self.path.startswith('/v1/neuralese/native-tensor-artifacts/'):
                aid = self.path.rsplit('/', 1)[-1]
                if aid in store_arts:
                    self._send(200, 'application/octet-stream', store_arts[aid])
                else:
                    self._send(404, 'application/json', b'{"error":"not-found"}')
                return
            self._send(404, 'application/json', b'{"error":"unknown"}')

        def do_PUT(self):  # noqa: N802
            length = int(self.headers.get('Content-Length') or '0')
            raw = self.rfile.read(length)
            seen.append(('PUT', self.path, raw))
            if self.path.startswith('/v1/neuralese/native-states/'):
                sid = self.path.rsplit('/', 1)[-1]
                store_states[sid] = raw
                self._send(201, 'application/json', json.dumps({'id': sid}).encode('utf-8'))
                return
            if self.path.startswith('/v1/neuralese/native-tensor-artifacts/'):
                aid = self.path.rsplit('/', 1)[-1]
                store_arts[aid] = raw
                self._send(201, 'application/json', json.dumps({'id': aid}).encode('utf-8'))
                return
            self._send(404, 'application/json', b'{"error":"unknown"}')

        def do_POST(self):  # noqa: N802
            length = int(self.headers.get('Content-Length') or '0')
            raw = self.rfile.read(length)
            seen.append(('POST', self.path, raw))
            body = json.loads(raw.decode('utf-8'))
            if self.path == '/v1/neuralese/native-states/write-text':
                self._send(201, 'application/json', json.dumps({'id': state_id, 'text': body['text']}).encode('utf-8'))
                return
            if self.path == '/v1/neuralese/native-states/capture':
                self._send(201, 'application/json', json.dumps({'id': state_id, 'source_text': 'captured'}).encode('utf-8'))
                return
            if self.path == '/v1/neuralese/native-states/init-body':
                self._send(201, 'application/json', json.dumps({'id': state_id, 'init': True}).encode('utf-8'))
                return
            if self.path == '/v1/neuralese/guidance/check':
                self._send(200, 'application/json', json.dumps({'ok': True}).encode('utf-8'))
                return
            if self.path == '/tokenize':
                self._send(200, 'application/json', json.dumps({'tokens': [10, 20]}).encode('utf-8'))
                return
            if self.path == '/detokenize':
                self._send(200, 'application/json', json.dumps({'content': 'hello'}).encode('utf-8'))
                return
            if self.path == '/apply-template':
                self._send(200, 'application/json', json.dumps({'prompt': '<think>'}).encode('utf-8'))
                return
            self._send(404, 'application/json', b'{"error":"unknown"}')

    backend, backend_url = _start_mock_server(_BackendHandler)
    proxy = trl.TinkerSamplingProxy(
        None,
        None,
        None,
        model_label='tinker://test',
        native_state_endpoint=backend_url + '/v1/chat/completions',  # verify normalization strips /v1/chat/completions
    )
    proxy.start()
    pbase = f'http://127.0.0.1:{proxy.port}'
    try:
        # GET /v1/neuralese/info (both root and /ep/<key> prefix)
        for path in ('/v1/neuralese/info', '/ep/ep-7/v1/neuralese/info'):
            with urllib.request.urlopen(pbase + path, timeout=5) as resp:
                info = json.loads(resp.read().decode('utf-8'))
            assert info['native_state']['enabled'] is True
            assert 'native.text-write' in info['capabilities']

        # POST write-text, capture, init-body, guidance/check
        for path, payload, expect_key in (
            ('/v1/neuralese/native-states/write-text', {'text': 'hello'}, 'id'),
            ('/v1/neuralese/native-states/capture', {'prompt_token_ids': [1], 'reply_token_ids': [2]}, 'source_text'),
            ('/v1/neuralese/native-states/init-body', {'messages': [], 'placeholder': state_id, 'text': 'hi'}, 'init'),
            ('/v1/neuralese/guidance/check', {'tokens': [1]}, 'ok'),
            ('/tokenize', {'content': 'hi'}, 'tokens'),
            ('/detokenize', {'tokens': [10, 20]}, 'content'),
            ('/apply-template', {'messages': [{'role': 'user', 'content': 'hi'}]}, 'prompt'),
        ):
            req = urllib.request.Request(
                pbase + path,
                data=json.dumps(payload).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
                method='POST',
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                out = json.loads(resp.read().decode('utf-8'))
            assert expect_key in out

        # PUT + GET binary native state and native tensor artifact
        new_sid = 'nzs1_' + 'c' * 52
        raw_state = b'\x01\x02\x03NZS-ROUNDTRIP\xff'
        put_req = urllib.request.Request(
            f'{pbase}/v1/neuralese/native-states/{new_sid}',
            data=raw_state,
            headers={'Content-Type': 'application/octet-stream', 'x-natlang-owner': 'test-owner'},
            method='PUT',
        )
        with urllib.request.urlopen(put_req, timeout=5) as resp:
            assert resp.status == 201
        with urllib.request.urlopen(f'{pbase}/v1/neuralese/native-states/{new_sid}', timeout=5) as resp:
            assert resp.read() == raw_state

        raw_art = b'\x09\x08NNT-ARTIFACT'
        put_art = urllib.request.Request(
            f'{pbase}/v1/neuralese/native-tensor-artifacts/{art_id}',
            data=raw_art,
            headers={'Content-Type': 'application/octet-stream'},
            method='PUT',
        )
        with urllib.request.urlopen(put_art, timeout=5) as resp:
            assert resp.status == 201
        with urllib.request.urlopen(f'{pbase}/v1/neuralese/native-tensor-artifacts/{art_id}', timeout=5) as resp:
            assert resp.read() == raw_art

        # Upstream 404 propagates cleanly
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(f'{pbase}/v1/neuralese/native-states/nzs1_' + 'z' * 52, timeout=5)
        assert exc_info.value.code == 404
    finally:
        proxy.stop()
        backend.shutdown()
        backend.server_close()

    # Without native_state_endpoint, /v1/neuralese/info returns clean 503
    unconfigured = trl.TinkerSamplingProxy(None, None, None, model_label='tinker://test')
    unconfigured.start()
    try:
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(f'http://127.0.0.1:{unconfigured.port}/v1/neuralese/info', timeout=5)
        assert exc_info.value.code == 503
    finally:
        unconfigured.stop()


def test_memetic_guidance_binding_direct_write_text_on_capable_server(tmp_path: Path):
    """When /v1/neuralese/info advertises native.text-write (Python, SGLang, or upgraded llama-server),
    guidance_binding uses POST /v1/neuralese/native-states/write-text directly."""
    state_id = 'nzs1_' + 'd' * 52
    state_bytes = b'DIRECT-WRITE-TEXT-STATE-BYTES'
    calls: list[str] = []

    class _DirectHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_GET(self):  # noqa: N802
            calls.append('GET ' + self.path)
            if self.path == '/v1/neuralese/info':
                payload = json.dumps({
                    'dialects': ['native-state/lfm3'],
                    'capabilities': ['chat', 'native.text-write', 'native.capture'],
                    'native_state': {'enabled': True, 'production': True, 'role_marker_ids': [100, 101, 102, 103], **IDENTITY},
                }).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            if self.path == f'/v1/neuralese/native-states/{state_id}':
                self.send_response(200)
                self.send_header('Content-Type', 'application/octet-stream')
                self.send_header('Content-Length', str(len(state_bytes)))
                self.end_headers()
                self.wfile.write(state_bytes)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):  # noqa: N802
            calls.append('POST ' + self.path)
            length = int(self.headers.get('Content-Length') or '0')
            body = json.loads(self.rfile.read(length).decode('utf-8'))
            if self.path == '/v1/neuralese/native-states/write-text':
                assert body == {'text': 'Check edge cases first.', 'type': 'Neuralese<ProgramGuidance>'}
                payload = json.dumps({'id': state_id}).encode('utf-8')
                self.send_response(201)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.send_response(500)
            self.end_headers()

    srv, url = _start_mock_server(_DirectHandler)
    try:
        binding = mw.guidance_binding(url, tmp_path, 'memetic:prog', 'Check edge cases first.')
        assert binding['native_state_id'] == state_id
        assert binding['program_guidance'] == mw.NATIVE_SENTINEL_OPEN + state_id + mw.NATIVE_SENTINEL_CLOSE
        assert Path(binding['native_state_artifact']['path']).read_bytes() == state_bytes
        assert calls == [
            'GET /v1/neuralese/info',
            'POST /v1/neuralese/native-states/write-text',
            f'GET /v1/neuralese/native-states/{state_id}',
        ]
    finally:
        srv.shutdown()
        srv.server_close()


def test_memetic_guidance_binding_grammar_fallback_and_opt_out(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Older llama-server without native.text-write transparently falls back to grammar-forced produce spans,
    with NATLANG_MEMETIC_GRAMMAR_FALLBACK=0 as an explicit opt-out."""
    state_id = 'nzs1_' + 'e' * 52
    state_bytes = b'GRAMMAR-FALLBACK-STATE-BYTES'
    recorded_chat: list[dict] = []

    class _OlderLlamaHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def _json(self, code: int, obj: dict):
            payload = json.dumps(obj).encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):  # noqa: N802
            if self.path == '/v1/neuralese/info':
                self._json(200, {
                    'dialects': ['native-state/lfm3'],
                    'capabilities': ['chat', 'score', 'store.native-state'],
                    'native_state': {'enabled': True, 'production': True, 'role_marker_ids': [100, 101, 102, 103], **IDENTITY},
                })
                return
            if self.path == f'/v1/neuralese/native-states/{state_id}':
                self.send_response(200)
                self.send_header('Content-Type', 'application/octet-stream')
                self.send_header('Content-Length', str(len(state_bytes)))
                self.end_headers()
                self.wfile.write(state_bytes)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):  # noqa: N802
            length = int(self.headers.get('Content-Length') or '0')
            body = json.loads(self.rfile.read(length).decode('utf-8'))
            if self.path == '/tokenize':
                content = body['content']
                mapping = {'<think>': [6], '</think>': [7], 'PROMPT_WITH_THINK': [1, 6]}
                self._json(200, {'tokens': mapping.get(content, [50, 51])})
                return
            if self.path == '/apply-template':
                self._json(200, {'prompt': 'PROMPT_WITH_THINK'})
                return
            if self.path == '/v1/chat/completions':
                recorded_chat.append(body)
                self._json(200, {
                    'choices': [{'message': {'role': 'assistant', 'content': ''}}],
                    'native_state': {'blocks': [{'id': state_id}]},
                })
                return
            self.send_response(404)
            self.end_headers()

    srv, url = _start_mock_server(_OlderLlamaHandler)
    try:
        monkeypatch.delenv('NATLANG_MEMETIC_GRAMMAR_FALLBACK', raising=False)
        binding = mw.guidance_binding(url, tmp_path, 'memetic:prog', 'Verify invariants before returning.')
        assert binding['native_state_id'] == state_id
        assert binding['program_guidance'] == mw.NATIVE_SENTINEL_OPEN + state_id + mw.NATIVE_SENTINEL_CLOSE
        assert Path(binding['native_state_artifact']['path']).read_bytes() == state_bytes
        assert len(recorded_chat) == 1
        assert recorded_chat[0]['messages'] == [{'role': 'user', 'content': 'Verify invariants before returning.'}]
        assert recorded_chat[0]['grammar'] == 'root ::= <[7]> <[100]> <[50]> <[51]> <[101]>'
        assert recorded_chat[0]['temperature'] == 0
        assert recorded_chat[0]['max_tokens'] == 6

        # Opt-out disables grammar fallback cleanly
        monkeypatch.setenv('NATLANG_MEMETIC_GRAMMAR_FALLBACK', '0')
        with pytest.raises(ValueError, match='NATLANG_MEMETIC_GRAMMAR_FALLBACK=0'):
            mw.guidance_binding(url, tmp_path / 'optout', 'memetic:prog', 'Verify invariants before returning.')
    finally:
        srv.shutdown()
        srv.server_close()


def test_put_state_closure_handles_nzs_only_server_cleanly_and_reports_diagnostics(tmp_path: Path):
    """put_state_closure succeeds on .nzs-only servers when .nzs is accepted and emits clear diagnostics when rejected."""
    sid = 'nzs1_' + 'f' * 52
    aid = 'nnt1_' + 'a' * 52
    build = tmp_path / 'build'
    (build / 'states').mkdir(parents=True)
    (build / 'artifacts').mkdir(parents=True)
    (build / 'states' / f'{sid}.nzs').write_bytes(b'NZS')
    (build / 'artifacts' / f'{aid}.nnt').write_bytes(b'NNT')

    reject_nzs = {'flag': False}
    seen_paths: list[str] = []

    class _NzsOnlyHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_PUT(self):  # noqa: N802
            length = int(self.headers.get('Content-Length') or '0')
            _ = self.rfile.read(length)
            seen_paths.append(self.path)
            if self.path.startswith('/v1/neuralese/native-tensor-artifacts/'):
                self.send_response(404)
                self.end_headers()
                self.wfile.write(b'not supported')
                return
            if reject_nzs['flag']:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b'missing derivation artifact')
                return
            self.send_response(201)
            self.end_headers()
            self.wfile.write(b'{"ok":true}')

    srv, url = _start_mock_server(_NzsOnlyHandler)
    try:
        # Case 1: info omits store.native-tensor-artifact -> skips .nnt cleanly, uploads .nzs and succeeds
        mw.put_state_closure(url, build, sid, info={'capabilities': ['chat', 'store.native-state']})
        assert seen_paths == [f'/v1/neuralese/native-states/{sid}']

        # Case 2: info=None -> tries .nnt (404), succeeds on .nzs -> succeeds cleanly
        seen_paths.clear()
        mw.put_state_closure(url, build, sid)
        assert f'/v1/neuralese/native-states/{sid}' in seen_paths

        # Case 3: .nzs fails because server lacks .nnt -> raises informative ValueError
        reject_nzs['flag'] = True
        with pytest.raises(ValueError, match='store.native-tensor-artifact'):
            mw.put_state_closure(url, build, sid, info={'capabilities': ['chat', 'store.native-state']})
    finally:
        srv.shutdown()
        srv.server_close()


def test_tinker_rl_loop_cli_validation_and_auto_launcher_wiring(tmp_path: Path):
    """CLI accepts all local native-state backend options, fails fast when none are given, and wires auto-launchers."""
    # Fail fast when --include-memetic-tasks is active with NO native-state backend
    args_missing = trl.parse_args([
        '--work', str(tmp_path),
        '--rubric-mix', 'counterfactual_lift=1.0',
        '--include-memetic-tasks',
    ])
    with pytest.raises(ValueError, match='--native-state-endpoint'):
        trl.validate_memetic_native_state_args(args_missing, {'counterfactual_lift': 1.0})

    # Accepted backends: --native-state-endpoint, --kb-consumer-endpoint, --worker-endpoint,
    # --memetic-llama-model, --memetic-student-checkpoint
    for extra in (
        ['--native-state-endpoint', 'http://127.0.0.1:8080'],
        ['--kb-consumer-endpoint', 'http://127.0.0.1:8081'],
        ['--worker-endpoint', 'http://127.0.0.1:8082'],
        ['--memetic-llama-model', str(tmp_path / 'm.gguf'), '--memetic-llama-ctx-size', '8192'],
        ['--memetic-student-checkpoint', str(tmp_path / 'ckpt.pt'), '--memetic-student-base', str(tmp_path / 'base'),
         '--memetic-backend', 'sglang'],
    ):
        a = trl.parse_args(['--work', str(tmp_path), '--rubric-mix', 'counterfactual_lift=1.0', '--include-memetic-tasks', *extra])
        trl.validate_memetic_native_state_args(a, {'counterfactual_lift': 1.0})

    # Mutually exclusive flags fail at parse time
    with pytest.raises(SystemExit):
        trl.parse_args(['--work', str(tmp_path), '--memetic-llama-model', 'a.gguf', '--memetic-student-checkpoint', 'b.pt'])
    with pytest.raises(SystemExit):
        trl.parse_args(['--work', str(tmp_path), '--native-state-endpoint', 'http://127.0.0.1:8080', '--memetic-llama-model', 'a.gguf'])

    # bind_memetic_task_row normalizes /v1/chat/completions to root URL
    raw_spec = tmp_path / 'spec.json'
    raw_spec.write_text(json.dumps({'schema': mw.SPEC_SCHEMA, 'out': None, 'endpoint': None}), encoding='utf-8')
    cfg = tmp_path / 'cfg.json'
    cfg.write_text('{}\n', encoding='utf-8')
    bound = trl.bind_memetic_task_row(
        {'id': 'memetic:norm', 'semantics': {'world': {'kind': 'memetic', 'task': str(raw_spec)}}},
        tmp_path / 'bound',
        endpoint='http://127.0.0.1:8090/v1/chat/completions',
        sampling_config=cfg,
    )
    assert json.loads(Path(bound['semantics']['world']['task']).read_text(encoding='utf-8'))['endpoint'] == 'http://127.0.0.1:8090'

    # Auto-launcher wiring: spin up a mock /v1/neuralese/info HTTP server and verify command construction + clean stop
    class _ReadyHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_GET(self):  # noqa: N802
            if self.path == '/v1/neuralese/info':
                payload = json.dumps({'dialects': ['native-state/lfm3'], 'native_state': {'enabled': True, **IDENTITY}}).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.send_response(404)
            self.end_headers()

    ready_srv, ready_url = _start_mock_server(_ReadyHandler)
    ready_port = int(ready_url.rsplit(':', 1)[-1])
    spawned: list[list[str]] = []
    terminated: list[str] = []

    class _FakeProc:
        def __init__(self, cmd, **_kwargs):
            spawned.append(list(cmd))
            self._alive = True

        def poll(self):
            return None if self._alive else 0

        def terminate(self):
            terminated.append('term')
            self._alive = False

        def wait(self, timeout=None):
            return 0

        def kill(self):
            self._alive = False

    try:
        # 1) llama-server launcher
        llama_args = trl.parse_args([
            '--work', str(tmp_path / 'w1'),
            '--memetic-llama-model', str(tmp_path / 'lfm3.gguf'),
            '--memetic-llama-bin', '/usr/local/bin/llama-server',
            '--memetic-llama-ctx-size', '12288',
        ])
        srv1 = trl.launch_local_native_state_server_from_args(
            llama_args, tmp_path / 'w1', popen_fn=_FakeProc, port=ready_port,
        )
        assert srv1 is not None
        assert srv1.endpoint == f'http://127.0.0.1:{ready_port}'
        assert spawned[-1][:7] == [
            '/usr/local/bin/llama-server', '--host', '127.0.0.1', '--port', str(ready_port),
            '--model', str(tmp_path / 'lfm3.gguf'),
        ]
        assert '--ctx-size' in spawned[-1] and '12288' in spawned[-1]
        srv1.stop()
        assert terminated == ['term']

        # 2) serve_native_checkpoint.py launcher
        ckpt_file = tmp_path / 'student.pt'
        ckpt_file.write_bytes(b'fake-checkpoint-bytes')
        ckpt_args = trl.parse_args([
            '--work', str(tmp_path / 'w2'),
            '--memetic-student-checkpoint', str(ckpt_file),
            '--memetic-student-base', str(tmp_path / 'base-model'),
            '--memetic-backend', 'sglang',
        ])
        srv2 = trl.launch_local_native_state_server_from_args(
            ckpt_args, tmp_path / 'w2', popen_fn=_FakeProc, port=ready_port,
        )
        assert srv2 is not None
        assert srv2.endpoint == f'http://127.0.0.1:{ready_port}'
        cmd2 = spawned[-1]
        assert cmd2[1].endswith('serve_native_checkpoint.py')
        assert '--checkpoint' in cmd2 and str(ckpt_file) in cmd2
        assert '--checkpoint-sha256' in cmd2
        assert '--base' in cmd2 and str(tmp_path / 'base-model') in cmd2
        assert '--engine' in cmd2 and 'sglang' in cmd2
        assert '--port' in cmd2 and str(ready_port) in cmd2
        srv2.stop()
        assert terminated == ['term', 'term']
    finally:
        ready_srv.shutdown()
        ready_srv.server_close()
