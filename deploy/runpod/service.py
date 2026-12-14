"""One authenticated streaming HTTP service for Pods and load-balanced Serverless."""
import asyncio
import contextlib
import hmac
import json
import os
import re
import shutil
import signal
import sys
import tempfile
from pathlib import Path

from aiohttp import ClientError, ClientSession, ClientTimeout, TCPConnector, web
from artifacts import client, stage
from release import source_identity

ROOT = Path(__file__).resolve().parents[2]
UPSTREAM = "http://127.0.0.1:18097"
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "host", "authorization", "x-natlang-token"}
COMPILER_ROUTES = frozenset({
    "/v1/natlang/compile-site",
    "/v1/natlang/compile-site/health",
    "/v1/compiler/support/query",
    "/v1/neuralese/info",
})
BLOCKED_ROUTES = frozenset({
    "/v1/neuralese/rebind-policy",
    "/v1/neuralese/sentinel",
})
SECRET_ENV_KEYS = ("NATLANG_SERVICE_TOKEN", "AWS_SECRET_ACCESS_KEY", "AWS_ACCESS_KEY_ID",
                   "AWS_SESSION_TOKEN", "RUNPOD_API_KEY", "RUNPOD_INFERENCE_KEY")

def normalize_path(path):
    return re.sub(r"/+", "/", path).rstrip("/") or "/"

def sanitize_error(error):
    text = str(error)
    for key in SECRET_ENV_KEYS:
        secret = os.environ.get(key)
        if secret:
            text = text.replace(secret, "<redacted>")
    return f"{type(error).__name__}: {text[:300]}" if text else type(error).__name__

def actor():
    # The reference launcher remains responsible for model identity and engine attestation.
    import serve_native_checkpoint
    from r2_store import R2Store
    serve_native_checkpoint.main(store_factory=R2Store)

def role():
    value = os.environ.get("NATLANG_SERVICE_ROLE", "inference")
    if value not in ("inference", "compiler", "vision", "native"):
        raise ValueError("invalid serving role")
    return value

def actor_command(root, manifest, sha, local_store, service_role, env):
    parts = manifest.get("components", {})
    engine = "sglang" if service_role == "inference" else "native"
    cmd = [sys.executable, __file__, "--actor", "--engine", engine,
           "--checkpoint", str(root / manifest["checkpoint"]), "--checkpoint-sha256", sha,
           "--base", str(root / manifest["base"]), "--host", "127.0.0.1", "--port", "18097",
           "--store-dir", str(local_store), "--device", "cpu" if service_role == "compiler" else "cuda",
           "--threads", env.get("NATLANG_THREADS", "4")]
    def attach(name, flag, required=False):
        if name in parts:
            cmd.extend((flag, str(root / parts[name])))
        elif required:
            raise ValueError(f"{service_role} requires {name}")
    if service_role == "inference":
        cmd += ["--sglang-python", sys.executable,
                "--hf-export-dir", str(Path(local_store) / "hf-export"),
                "--sglang-context", env.get("NATLANG_CONTEXT", "8192"),
                "--sglang-max-running", env.get("NATLANG_MAX_RUNNING", "8"),
                "--sglang-kv-gb", env.get("NATLANG_KV_GB", "2"),
                "--sglang-adapter-slots", env.get("NATLANG_ADAPTER_SLOTS", "4")]
        if "shared_basis" in parts:
            attach("shared_basis", "--sglang-shared-basis")
            cmd += ["--sglang-shared-basis-slots", env.get("NATLANG_SHARED_BASIS_SLOTS", "8")]
    if service_role in ("inference", "vision", "native"):
        attach("decision_head", "--decision-head")
        attach("adapter_release", "--adapter-release")
    colocated = service_role == "inference" and env.get("NATLANG_COLOCATE_COMPILER", "1") != "0" and "compiler" in parts
    if service_role == "compiler" or colocated:
        attach("compiler", "--t3-compiler-state", True)
        attach("scoped_kb", "--t3-kb")
        attach("admission", "--t3-kb-admission-rows")
        attach("seed_kb", "--t3-seed-kb")
        attach("query_projector", "--t3-native-query-projector")
        attach("writer_snapshot", "--t3-writer-snapshot")
        cmd += ["--t3-device", "cuda" if colocated else "cpu", "--t3-kb-index", "ivf", "--t3-seed-kb-index", "ivf", "--t3-immutable-kb"]
        if colocated:
            cmd += ["--t3-share-sglang-engine"]
    if service_role == "vision":
        attach("vision_bridge", "--vision-bridge", True)
        attach("vision_base", "--vl-base", True)
        cmd += ["--vision-bridge-strict-sha"]
    return cmd

def prepare():
    service_role = role()
    cache = Path(os.environ.get("NATLANG_CACHE_DIR", "/workspace/natlang-cache"))
    colocate = service_role == "inference" and os.environ.get("NATLANG_COLOCATE_COMPILER", "1") != "0"
    root, manifest, sha = stage(client(), os.environ["NATLANG_R2_BUCKET"],
                                os.environ["NATLANG_DEPLOY_MANIFEST_KEY"],
                                os.environ["NATLANG_DEPLOY_MANIFEST_SHA256"], cache, role="integrated" if colocate else service_role)
    if manifest["schema"].endswith("/2"):
        source_identity(manifest, json.loads((ROOT / "deploy/runpod/image-source.json").read_text()))
    # R2 owns artifacts. Keep disposable state and HF export on the sized cache disk, not /tmp.
    runtime_root = cache / "runtime"
    runtime_root.mkdir(parents=True, exist_ok=True)
    local_store = tempfile.mkdtemp(prefix="natlang-state-", dir=runtime_root)
    child_env = {**os.environ, "NATLANG_T3_SUPPORT_WRITE": "0", "HF_HUB_OFFLINE": "1"}
    writer = manifest.get("components", {}).get("writer_snapshot")
    if (service_role == "compiler" or colocate) and writer:
        snapshots = Path(local_store) / "hf-hub" / "models--perplexity-ai--pplx-embed-v2-late-0.6b" / "snapshots"
        snapshots.mkdir(parents=True)
        for revision in (root / writer).iterdir():
            if revision.is_dir():
                (snapshots / revision.name).symlink_to(revision.resolve(), target_is_directory=True)
        child_env["HF_HUB_CACHE"] = str(Path(local_store) / "hf-hub")
    return actor_command(root, manifest, sha, local_store, service_role, os.environ), child_env, local_store, {
        "role": service_role, "compiler_colocated": colocate and "compiler" in manifest.get("components", {}), "manifest_sha256": os.environ["NATLANG_DEPLOY_MANIFEST_SHA256"],
        "source": manifest.get("source", {}), "components": sorted(manifest.get("components", {})),
        "require_full": bool(manifest.get("require_full")), "checkpoint_sha256": sha}

async def supervise(app):
    try:
        command, child_env, local_store, release_info = await asyncio.to_thread(prepare)
        app["local_store"] = local_store
        app["release_info"] = release_info
        app["child"] = await asyncio.create_subprocess_exec(*command, start_new_session=True, env=child_env)
        code = await app["child"].wait()
        app["failed"] = True
        print(f"native actor exited: {code}", flush=True)
    except asyncio.CancelledError:
        raise
    except Exception as error:
        app["failed"] = True
        print(f"native actor startup failed: {sanitize_error(error)}", flush=True)

async def lifecycle(app):
    app["http"] = ClientSession(timeout=ClientTimeout(total=None, connect=5), auto_decompress=False,
                                connector=TCPConnector(limit=int(os.environ.get("NATLANG_HTTP_CONCURRENCY", "128"))))
    app["child"] = None
    app["local_store"] = None
    app["failed"] = False
    app["release_info"] = None
    task = asyncio.create_task(supervise(app))
    yield
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
    child = app["child"]
    if child is not None and child.returncode is None:
        with contextlib.suppress(ProcessLookupError):
            os.killpg(child.pid, signal.SIGTERM)
        try:
            await asyncio.wait_for(child.wait(), 20)
        except asyncio.TimeoutError:
            with contextlib.suppress(ProcessLookupError):
                os.killpg(child.pid, signal.SIGKILL)
            await child.wait()
    if app.get("local_store"):
        shutil.rmtree(app["local_store"], ignore_errors=True)
    await app["http"].close()

async def ping(request):
    if request.app["failed"]:
        return web.Response(status=503)
    try:
        async with request.app["http"].get(UPSTREAM + "/v1/neuralese/info", timeout=ClientTimeout(total=3)) as res:
            info = await res.json()
            if res.status == 200 and info.get("native_state", {}).get("enabled"):
                release = request.app["release_info"]
                if not release or not ready_for_release(info, release):
                    return web.Response(status=204)
                return web.Response(status=200, text="ready")
    except (ClientError, OSError, ValueError, asyncio.TimeoutError):
        pass
    return web.Response(status=204)

def ready_for_release(info, release):
    if info.get("native_state", {}).get("checkpoint_sha256") != release["checkpoint_sha256"]:
        return False
    capabilities = set(info.get("capabilities") or ())
    parts = set(release["components"])
    service_role = release["role"]
    if service_role in ("inference", "vision", "native") and "decision_head" in parts and "decision.head" not in capabilities:
        return False
    if service_role == "vision" and "native.images" not in capabilities:
        return False
    if service_role == "inference" and "shared_basis" in parts:
        engine = info.get("rl_policy_binding", {}).get("serving_engine", {})
        if not engine.get("shared_basis_slots"):
            return False
    if service_role == "compiler" or release.get("compiler_colocated"):
        health = info.get("compile_site") or {}
        if "compiler.compile-site" not in capabilities or not health.get("compilerSha"):
            return False
        if health.get("policySha") != release["checkpoint_sha256"]:
            return False
        for component, field in (("scoped_kb", "hasScopedKb"), ("seed_kb", "hasSeedKb"),
                                 ("query_projector", "hasQueryProjector"), ("writer_snapshot", "hasWriter")):
            if component in parts and not health.get(field):
                return False
        if release["require_full"] and not (health.get("hasBasis") and health.get("hasWriter") and health.get("hasQueryProjector")):
            return False
    return True

def authorized(request):
    supplied = request.headers.get("X-Natlang-Token", "")
    if not supplied:
        auth = request.headers.get("Authorization", "")
        if len(auth) > 7 and auth[:7].lower() == "bearer ":
            supplied = auth[7:]
    if not supplied:
        return False
    return hmac.compare_digest(supplied.encode(), request.app["token"].encode())

async def proxy(request):
    if not authorized(request):
        return web.json_response({"error": "unauthorized"}, status=401)
    norm = normalize_path(request.path)
    if request.method not in ("GET", "POST", "PUT") or not norm.startswith("/v1/") or norm in BLOCKED_ROUTES:
        return web.Response(status=404)
    if norm == "/v1/natlang/deployment-info":
        release = request.app["release_info"]
        return web.json_response(release if release else {"error": "initializing"}, status=200 if release else 503)
    service_role = request.app.get("role") or role()
    if service_role == "compiler" and norm not in COMPILER_ROUTES:
        return web.Response(status=404)
    if norm.endswith(("/support/record", "/reload-kb")):
        return web.json_response({"error": "immutable knowledge snapshot; publish through the authoring service"}, status=409)
    # Serving releases are immutable; weight replacement and training-controller sentinel stay private.
    headers = {k: v for k, v in request.headers.items() if k.lower() not in HOP and k.lower() != "content-length"}
    # The native HTTP server expects a known Content-Length. Bound buffering at the gateway.
    body = await request.read() if request.can_read_body else None
    response = None
    try:
        async with request.app["http"].request(request.method, UPSTREAM + request.raw_path,
                                               data=body, headers=headers, allow_redirects=False) as upstream:
            response = web.StreamResponse(status=upstream.status,
                headers={k: v for k, v in upstream.headers.items() if k.lower() not in HOP})
            await response.prepare(request)
            async for chunk in upstream.content.iter_any():
                await response.write(chunk)
            await response.write_eof()
            return response
    except (ClientError, OSError, asyncio.TimeoutError):
        if response is not None and response.prepared:
            # Headers are already sent; signal a broken stream rather than emit
            # a second status line or pretend the generation completed.
            if request.transport is not None:
                request.transport.close()
            return response
        return web.json_response({"error": "native actor unavailable"}, status=503)

def main():
    token = os.environ.get("NATLANG_SERVICE_TOKEN", "")
    if len(token) < 32:
        raise SystemExit("NATLANG_SERVICE_TOKEN must be a high-entropy secret of at least 32 characters")
    port = int(os.environ.get("PORT", "8000"))
    if int(os.environ.get("PORT_HEALTH", str(port))) != port:
        raise SystemExit("PORT and PORT_HEALTH must match")
    app = web.Application(client_max_size=30 * 1024 * 1024)
    app["token"] = token
    app["role"] = role()
    app.cleanup_ctx.append(lifecycle)
    app.router.add_get("/ping", ping)
    app.router.add_route("*", "/{path:.*}", proxy)
    web.run_app(app, host="0.0.0.0", port=port, handler_cancellation=True, access_log=None)

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--actor":
        del sys.argv[1]
        sys.path.insert(0, str(ROOT / "scripts/neuralese_data"))
        actor()
    else:
        main()
