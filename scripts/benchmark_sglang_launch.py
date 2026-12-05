#!/usr/bin/env python3
"""Launch an existing frozen SGLang snapshot and record its local provenance.

Invoke inside the host memory ledger. No model download, weight update or package
installation is performed. The caller supplies the installed source and snapshot.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import sys
import time


def digest(path: Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def private_api_key(path: Path) -> str:
    """Read an owner-only credential without returning its value in errors."""
    info = path.stat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
        raise ValueError("upstream API key must be an owner-only regular file")
    value = path.read_text().strip()
    if len(value) < 32 or not value.isascii() or any(char.isspace() for char in value):
        raise ValueError("upstream API key must be a nonempty private ASCII token of at least 32 characters")
    return value


def run_private_server(command: list[str], key: str) -> int:
    """Keep the upstream's unredacted argument logger out of the journal.

    All child output, including subprocess stderr, shares this pipe. The raw
    credential is never included in our identity, launch event, or exceptions.
    """
    child = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    handlers = {}
    for signum in (signal.SIGTERM, signal.SIGINT):
        handlers[signum] = signal.signal(signum, lambda signum, _frame: child.send_signal(signum))
    try:
        assert child.stdout is not None
        needle = key.encode()
        for line in child.stdout:
            sys.stdout.buffer.write(line.replace(needle, b"<redacted-upstream-key>"))
            sys.stdout.buffer.flush()
        return child.wait()
    finally:
        for signum, handler in handlers.items():
            signal.signal(signum, handler)
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=25)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--model-id", required=True)
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--api-key-file", type=Path, required=True)
    parser.add_argument("--port", type=int, default=9540)
    parser.add_argument("--context-tokens", type=int, default=16384)
    parser.add_argument("--max-running", type=int, default=2)
    parser.add_argument("--memory-fraction", type=float, default=0.75)
    parser.add_argument("--max-seconds", type=int, default=3600)
    args = parser.parse_args()
    if args.max_seconds < 1:
        raise ValueError("a positive bounded server lifetime is required")
    key = private_api_key(args.api_key_file)
    # Public health endpoints must not perform unaccounted model work.
    os.environ["SGLANG_DIAG_BYPASS_HEALTH_GENERATE"] = "1"
    snapshot, source = args.snapshot.resolve(), args.source_dir.resolve()
    files = ("model.safetensors", "config.json", "tokenizer.json",
             "tokenizer_config.json", "chat_template.jinja", "generation_config.json",
             "configuration_lfm3.py", "modeling_lfm3.py", "lfm3_conv.py")
    hashes = {name: {"sha256": digest(snapshot / name), "bytes": (snapshot / name).stat().st_size}
              for name in files}
    runtime = source / "python/sglang"
    runtime_files = sorted(runtime.rglob("*.py"))
    tree = hashlib.sha256()
    for path in runtime_files:
        tree.update(str(path.relative_to(runtime)).encode() + b"\0" + digest(path).encode() + b"\n")
    commit = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
    modified = subprocess.run(["git", "-C", str(source), "diff", "--quiet", "HEAD", "--", "python"]).returncode != 0
    versions = {}
    for package in ("sglang", "torch", "transformers", "flashinfer-python", "sgl-kernel"):
        try:
            versions[package] = importlib.metadata.version(package)
        except importlib.metadata.PackageNotFoundError:
            versions[package] = None
    # Match the existing actor launcher's installed-toolkit selection. The system
    # nvcc may be older than the wheels even when the installed CUDA runtime works.
    cuda = Path(os.environ.get("CUDA_HOME", "/usr/local/cuda"))
    if not (cuda / "bin/nvcc").exists():
        wheel = sorted(Path(sys.executable).parent.parent.glob("lib/python3*/site-packages/nvidia/cu1*/bin/nvcc"))
        if wheel:
            cuda = wheel[-1].parent.parent
    if not (cuda / "bin/nvcc").exists():
        raise RuntimeError("no compatible installed CUDA toolkit; pass CUDA_HOME explicitly")
    os.environ["CUDA_HOME"] = str(cuda)
    os.environ["PATH"] = os.pathsep.join((str(Path(sys.executable).parent), str(cuda / "bin"), os.environ.get("PATH", "")))
    os.environ["MAX_JOBS"] = "1"
    cuda_version = subprocess.check_output([str(cuda / "bin/nvcc"), "--version"], text=True).strip()
    command = [sys.executable, "-m", "sglang.launch_server",
               "--model-path", str(snapshot), "--served-model-name", args.model_id,
               "--host", "127.0.0.1", "--port", str(args.port),
               "--api-key", "<private-upstream-key>", "--tokenizer-worker-num", "1",
               "--trust-remote-code", "--dtype", "bfloat16", "--context-length", str(args.context_tokens),
               "--max-running-requests", str(args.max_running),
               "--max-total-tokens", str(args.context_tokens * args.max_running),
               "--chunked-prefill-size", "2048",
               "--mem-fraction-static", str(args.memory_fraction),
               "--disable-cuda-graph", "--max-mamba-cache-size", "8",
               "--tool-call-parser", "qwen3_coder", "--reasoning-parser", "qwen3",
               "--default-chat-template-kwargs", '{"enable_thinking":false}',
               "--random-seed", "42"]
    launched_at = time.time()
    supervisor = ["timeout", "--signal=TERM", "--kill-after=20s", f"{args.max_seconds}s", *command]
    identity = {"schema": "natlang.benchmark-backend/1", "backend": "sglang",
                "model_id": args.model_id, "revision": args.revision,
                "snapshot_files": hashes, "server_commit": commit,
                "server_python_modified": modified, "server_python_tree_sha256": tree.hexdigest(),
                "packages": versions, "weight_dtype": "bfloat16", "quantization": None,
                "cuda_home": str(cuda), "cuda_version": cuda_version, "compile_jobs": 1,
                "command": command, "launcher_sha256": digest(Path(__file__)),
                "context_tokens": args.context_tokens, "max_running": args.max_running,
                "enable_thinking": False, "port": args.port,
                "upstream_auth": "private-file-bearer", "health_generation": False,
                "lifetime_seconds": args.max_seconds, "launched_at_unix": launched_at,
                "expires_at_unix": launched_at + args.max_seconds, "supervisor": supervisor}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(identity, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"event": "benchmark-sglang-launch", "identity": str(args.output),
                      "model_id": args.model_id, "revision": args.revision,
                      "model_sha256": hashes["model.safetensors"]["sha256"]}), flush=True)
    private_command = list(supervisor)
    private_command[private_command.index("--api-key") + 1] = key
    returncode = run_private_server(private_command, key)
    raise SystemExit(returncode if returncode >= 0 else 128 - returncode)


if __name__ == "__main__":
    main()
