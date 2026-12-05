#!/usr/bin/env python3
"""Private per-cell HTTP transport for network-isolated benchmark workers.

The host binds a Unix socket and forwards only exact, predeclared method/path
pairs to its fixed loopback model proxy. A worker-side loopback server adapts
ordinary OpenAI clients to that socket; the container has no network interface
other than its private loopback. Neither side forwards authorization headers.
"""
from __future__ import annotations

from contextlib import contextmanager
import http.client
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import socket
import socketserver
import tempfile
import threading
import time
from urllib.parse import urlsplit, urlunsplit

MAX_BODY_BYTES = 4 * 1024 * 1024
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
MAX_RECORDED_REQUESTS = 256


def endpoint(value: str):
    parsed = urlsplit(value)
    if (parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost", "::1")
            or parsed.username or parsed.password or parsed.query or parsed.fragment
            or not parsed.path.startswith("/") or parsed.path.startswith("//")):
        raise ValueError("transport requires a credential-free loopback HTTP endpoint")
    _ = parsed.port
    return parsed


class UnixHTTPConnection(http.client.HTTPConnection):
    def __init__(self, path: str, timeout: float):
        super().__init__("localhost", timeout=timeout)
        self.socket_path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        try:
            self.sock.connect(self.socket_path)
        except BaseException:
            self.sock.close()
            self.sock = None
            raise


class BoundedThreads(socketserver.ThreadingMixIn):
    daemon_threads = True
    block_on_close = False

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


class UnixServer(BoundedThreads, socketserver.UnixStreamServer):
    request_queue_size = 4

    def __init__(self, address, forward, allowed):
        self.forward = forward
        self.allowed = allowed
        self.slots = threading.BoundedSemaphore(4)
        super().__init__(address, RelayHandler)


class TCPServer(BoundedThreads, HTTPServer):
    request_queue_size = 4

    def __init__(self, address, forward):
        self.forward = forward
        self.allowed = None
        self.slots = threading.BoundedSemaphore(4)
        super().__init__(address, RelayHandler)


class RelayHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, *_args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def send_payload(self, status, content_type, payload):
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def reject(self, status, message):
        self.send_payload(status, "application/json", json.dumps({"error": message}).encode())

    def dispatch(self):
        # Validate the raw target too: BaseHTTPRequestHandler normalizes //.
        raw_parts = self.raw_requestline.split()
        raw_target = raw_parts[1].decode("iso-8859-1") if len(raw_parts) >= 2 else ""
        if (raw_target != self.path or not self.path.startswith("/") or self.path.startswith("//")
                or "?" in self.path or "#" in self.path
                or self.command not in ("GET", "POST")
                or (self.server.allowed is not None and (self.command, self.path) not in self.server.allowed)):
            self.reject(403, "benchmark-transport-route-denied")
            return
        lengths = self.headers.get_all("Content-Length", [])
        if self.headers.get_all("Transfer-Encoding") or len(lengths) > 1:
            self.reject(400, "benchmark-transport-framing-denied")
            return
        try:
            length = int(lengths[0]) if lengths else 0
        except ValueError:
            self.reject(400, "benchmark-transport-invalid-length")
            return
        if length < 0 or length > MAX_BODY_BYTES or (self.command == "GET" and length):
            self.reject(413, "benchmark-transport-body-limit")
            return
        if self.command == "POST" and not lengths:
            self.reject(411, "benchmark-transport-length-required")
            return
        try:
            body = self.rfile.read(length)
            if len(body) != length:
                self.reject(400, "benchmark-transport-incomplete-body")
                return
            status, content_type, payload = self.server.forward(self.command, self.path, body)
            self.send_payload(status, content_type, payload)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:
            self.reject(502, "benchmark-transport-upstream-failed:" + type(exc).__name__)

    do_GET = dispatch
    do_POST = dispatch
    do_PUT = dispatch
    do_DELETE = dispatch
    do_PATCH = dispatch
    do_HEAD = dispatch
    do_OPTIONS = dispatch
    do_CONNECT = dispatch


def exchange(connection, method: str, path: str, body: bytes):
    try:
        # Keep destination/framing under relay control. Do not forward Host,
        # Authorization, proxy, or redirect headers supplied by the worker.
        connection.request(method, path, body=body if method == "POST" else None,
                           headers={"Content-Type": "application/json", "Accept": "application/json"})
        response = connection.getresponse()
        payload = response.read(MAX_RESPONSE_BYTES + 1)
        if len(payload) > MAX_RESPONSE_BYTES:
            raise ValueError("benchmark-transport-response-limit")
        return response.status, response.getheader("Content-Type", "application/json"), payload
    finally:
        connection.close()


class HostRelay:
    """One private Unix listener with fixed origin and exact route permissions."""

    def __init__(self, base_url: str, score_url: str | None, timeout_s: float):
        base = endpoint(base_url)
        origin = (base.scheme, base.hostname, base.port or 80)
        routes = {
            ("POST", base.path.rstrip("/") + "/chat/completions"),
            ("GET", base.path.rstrip("/") + "/models"),
        }
        if score_url:
            score = endpoint(score_url)
            if (score.scheme, score.hostname, score.port or 80) != origin:
                raise ValueError("score and chat must use the same guarded proxy origin")
            routes.add(("POST", score.path))
        self.temporary = tempfile.TemporaryDirectory(prefix="nlbench-")
        self.directory = Path(self.temporary.name)
        self.directory.chmod(0o700)
        self.socket_path = self.directory / "model.sock"
        self.origin = origin
        self.routes = routes
        self.timeout_s = timeout_s
        self.requests = []
        self.request_count = 0
        self.lock = threading.Lock()
        self.thread = None
        self.closed = False
        try:
            self.server = UnixServer(str(self.socket_path), self.forward, routes)
            self.socket_path.chmod(0o600)
        except BaseException:
            self.temporary.cleanup()
            raise

    def forward(self, method, path, body):
        if (method, path) not in self.routes:
            raise ValueError("benchmark-transport-route-denied")
        started = time.monotonic()
        row = {"method": method, "path": path, "request_bytes": len(body), "status": "dispatched"}
        with self.lock:
            self.request_count += 1
            if len(self.requests) < MAX_RECORDED_REQUESTS:
                self.requests.append(row)
        try:
            response = exchange(http.client.HTTPConnection(self.origin[1], self.origin[2],
                                                           timeout=self.timeout_s), method, path, body)
            row["status"] = response[0]
            row["response_bytes"] = len(response[2])
            return response
        except Exception as exc:
            row["status"] = "failed"
            row["error_type"] = type(exc).__name__
            raise
        finally:
            row["wall_time_s"] = time.monotonic() - started

    def receipt(self):
        return {"kind": "private-unix-http-relay", "container_network": "none",
                "routes": [{"method": method, "path": path} for method, path in sorted(self.routes)],
                "forwarded_requests": self.request_count, "requests": self.requests,
                "records_truncated": self.request_count > len(self.requests)}

    def __enter__(self):
        self.thread = threading.Thread(target=self.server.serve_forever,
                                       kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()
        return self

    def close(self):
        if self.closed:
            return
        self.closed = True
        if self.thread is not None:
            self.server.shutdown()
            self.thread.join(timeout=1)
        self.server.server_close()
        self.temporary.cleanup()

    def __exit__(self, *_args):
        self.close()


@contextmanager
def worker_relay(socket_path: str, base_url: str, score_url: str | None, timeout_s: float):
    base = endpoint(base_url)
    score = endpoint(score_url) if score_url else None

    def forward(method, path, body):
        return exchange(UnixHTTPConnection(socket_path, timeout_s), method, path, body)

    server = TCPServer(("127.0.0.1", 0), forward)
    thread = threading.Thread(target=server.serve_forever,
                              kwargs={"poll_interval": 0.05}, daemon=True)
    thread.start()
    authority = "127.0.0.1:" + str(server.server_port)
    try:
        yield (urlunsplit(("http", authority, base.path, "", "")),
               urlunsplit(("http", authority, score.path, "", "")) if score else None)
    finally:
        server.shutdown()
        thread.join(timeout=1)
        server.server_close()
