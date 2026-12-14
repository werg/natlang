"""Plan or explicitly create/replace Runpod REST v2 resources. Never print secrets."""
import argparse
import json
import os
import re
import urllib.error
import urllib.request

API = "https://v2-rest.runpod.io/v2"
REQUIRED = ("NATLANG_R2_ENDPOINT", "NATLANG_R2_BUCKET", "NATLANG_R2_STATE_PREFIX",
            "NATLANG_DEPLOY_MANIFEST_KEY", "NATLANG_DEPLOY_MANIFEST_SHA256",
            "NATLANG_SERVICE_TOKEN", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY")
OPTIONAL = ("AWS_SESSION_TOKEN", "NATLANG_CONTEXT", "NATLANG_KV_GB", "NATLANG_MAX_RUNNING",
            "NATLANG_ADAPTER_SLOTS", "NATLANG_CACHE_DIR", "NATLANG_HTTP_CONCURRENCY",
            "NATLANG_SERVICE_ROLE", "NATLANG_THREADS", "NATLANG_SHARED_BASIS_SLOTS",
            "NATLANG_COLOCATE_COMPILER", "NATLANG_KB_RANGE_CACHE_BYTES")

def plan(args, env):
    if not re.fullmatch(r"[^\s]+@sha256:[0-9a-f]{64}", args.image):
        raise ValueError("use an immutable private image digest")
    body = {"name": args.name, "image": args.image, "registry": args.registry,
            "disk": args.disk, "ports": ["8000/http"], "env": env}
    role = env.get("NATLANG_SERVICE_ROLE", "inference")
    if role not in ("inference", "compiler", "vision", "native"):
        raise ValueError("invalid serving role")
    cpu = role == "compiler"
    if cpu:
        if not args.cpu_flavor or args.vcpus < 2 or args.vcpus & (args.vcpus - 1):
            raise ValueError("compiler requires an explicit catalog CPU flavor and power-of-two vCPU count")
        compute = {"cpu": {"id": args.cpu_flavor, "vcpuCount": args.vcpus}}
    else:
        compute = {"gpu": {"id": args.gpu, "count": 1, "minRamPerGpu": 32, "minCudaVersion": "13.0"}}
    if args.mode == "pod":
        body.update(cloud="SECURE" if cpu else args.cloud, **compute)
    else:
        if not 0 <= args.min_workers <= args.max_workers or args.max_workers == 0:
            raise ValueError("invalid worker bounds")
        if args.requests_per_worker < 1:
            raise ValueError("requests per worker must be positive")
        compute = {"cpu": [compute["cpu"]]} if cpu else {"gpu": {"pools": [args.pool], "count": 1, "minCudaVersion": "13.0"}}
        body.update(type="LOAD_BALANCER", **compute,
                    workers={"min": args.min_workers, "max": args.max_workers, "idleTimeout": args.idle_timeout, "initTimeout": args.init_timeout},
                    scaling={"type": "REQUEST_COUNT", "requestCount": args.requests_per_worker})
    return body

def request(method, path, body=None):
    req = urllib.request.Request(API + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + os.environ["RUNPOD_API_KEY"],
                 "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as response:
            raw = response.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        # The provider may echo environment variables in errors. Do not log its body.
        raise SystemExit(f"Runpod rejected {method} {path}: HTTP {error.code}") from None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("pod", "serverless"))
    parser.add_argument("--image", required=True)
    parser.add_argument("--registry", required=True, help="Runpod credential ID for the private registry")
    parser.add_argument("--name", default="natlang-neuralese")
    parser.add_argument("--disk", type=int, default=80)
    parser.add_argument("--cloud", choices=("COMMUNITY", "SECURE"), default="SECURE")
    parser.add_argument("--role", choices=("inference", "compiler", "vision", "native"), default=os.environ.get("NATLANG_SERVICE_ROLE", "inference"))
    parser.add_argument("--cpu-flavor", help="Runpod catalog CPU flavor ID for compiler role")
    parser.add_argument("--vcpus", type=int, default=8)
    parser.add_argument("--gpu", default="NVIDIA L4")
    parser.add_argument("--pool", default="ADA_24")
    parser.add_argument("--min-workers", type=int, default=0)
    parser.add_argument("--max-workers", type=int, default=2)
    parser.add_argument("--requests-per-worker", type=int, default=4)
    parser.add_argument("--idle-timeout", type=int, default=60)
    parser.add_argument("--init-timeout", type=int, default=600)
    parser.add_argument("--apply", action="store_true", help="explicitly authorize paid resource creation")
    args = parser.parse_args()
    env = {key: os.environ[key] for key in (*REQUIRED, *OPTIONAL) if os.environ.get(key)}
    env.update(PORT="8000", PORT_HEALTH="8000", NATLANG_SERVICE_ROLE=args.role)
    body = plan(args, env)
    path = "/pods" if args.mode == "pod" else "/serverless"
    if not args.apply:
        print(json.dumps({**body, "env": {k: "<configured>" for k in env}, "method": "POST", "path": path}, indent=2))
        return
    missing = [key for key in REQUIRED if not env.get(key)]
    if missing:
        parser.error("missing runtime settings: " + ", ".join(missing))
    if len(env["NATLANG_SERVICE_TOKEN"]) < 32 or not re.fullmatch(r"[a-f0-9]{64}", env["NATLANG_DEPLOY_MANIFEST_SHA256"]):
        parser.error("invalid token or manifest digest")
    if not env["NATLANG_R2_ENDPOINT"].startswith("https://") or not env["NATLANG_R2_STATE_PREFIX"].strip("/"):
        parser.error("NATLANG_R2_ENDPOINT must be HTTPS and NATLANG_R2_STATE_PREFIX must be non-empty")
    result = request("POST", path, body)
    # No automatic retry of resource creation: a lost response could otherwise create two paid instances.
    print(json.dumps({key: result[key] for key in ("id", "name", "status", "cost", "requestUrls") if key in result}, indent=2))

if __name__ == "__main__":
    main()
