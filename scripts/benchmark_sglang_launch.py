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
import subprocess
import sys
import time


def digest(path: Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--model-id", required=True)
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--port", type=int, default=9540)
    parser.add_argument("--context-tokens", type=int, default=16384)
    parser.add_argument("--max-running", type=int, default=2)
    parser.add_argument("--memory-fraction", type=float, default=0.75)
    parser.add_argument("--max-seconds", type=int, default=3600)
    args = parser.parse_args()
    if args.max_seconds < 1:
        raise ValueError("a positive bounded server lifetime is required")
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
                "lifetime_seconds": args.max_seconds, "launched_at_unix": launched_at,
                "expires_at_unix": launched_at + args.max_seconds, "supervisor": supervisor}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(identity, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"event": "benchmark-sglang-launch", "identity": str(args.output),
                      "model_id": args.model_id, "revision": args.revision,
                      "model_sha256": hashes["model.safetensors"]["sha256"]}), flush=True)
    os.execvp(supervisor[0], supervisor)


if __name__ == "__main__":
    main()
