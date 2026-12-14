"""Live, authenticated compiler-to-inference acceptance; no deployment or mutation of weights."""
import argparse
import json
import os
import urllib.request
from urllib.parse import urlsplit


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("redirect refused")


def normalize_endpoint(base):
    parsed = urlsplit(base)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("use HTTPS endpoints without embedded credentials or query parameters")
    return base.rstrip("/").removesuffix("/v1")


def resolve_compiler_credentials(inference, compiler, env):
    token = env["NATLANG_SERVICE_TOKEN"]
    gpu_key = env.get("RUNPOD_INFERENCE_KEY")
    inf_base = normalize_endpoint(inference)
    comp_base = normalize_endpoint(compiler or inference)
    same = comp_base == inf_base
    cpu_token = env.get("NATLANG_COMPILE_SITE_TOKEN") or (token if same else token)
    cpu_key = env.get("NATLANG_COMPILE_SITE_API_KEY") if not same else (env.get("NATLANG_COMPILE_SITE_API_KEY") or gpu_key)
    return inf_base, comp_base, token, gpu_key, cpu_token, cpu_key


def call(base, path, token, key=None, payload=None):
    base = normalize_endpoint(base)
    headers = {"Content-Type": "application/json", "X-Natlang-Token": token,
               "x-natlang-owner": "runpod-qualification"}
    if key:
        headers["Authorization"] = "Bearer " + key
    req = urllib.request.Request(base + path, headers=headers,
                                 data=json.dumps(payload).encode() if payload is not None else None)
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=310) as response:
        return json.load(response)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--inference", required=True)
    p.add_argument("--compiler", default=None, help="optional separate T3 compiler endpoint (defaults to --inference)")
    p.add_argument("--model", default="native-lfm3")
    p.add_argument("--header", default="Classify this ticket as billing or technical.")
    a = p.parse_args()
    inf_base, comp_base, token, gpu_key, cpu_token, cpu_key = resolve_compiler_credentials(a.inference, a.compiler, os.environ)
    def gpu(path, payload=None):
        return call(inf_base, path, token, gpu_key, payload)
    def cpu(path, payload=None):
        return call(comp_base, path, cpu_token, cpu_key, payload)
    i = gpu("/v1/natlang/deployment-info")
    c = cpu("/v1/natlang/deployment-info")
    require(i["manifest_sha256"] == c["manifest_sha256"], "release mismatch")
    expected = os.environ.get("NATLANG_DEPLOY_MANIFEST_SHA256")
    require(not expected or i["manifest_sha256"] == expected, "unexpected manifest")
    info = gpu("/v1/neuralese/info")
    ci = cpu("/v1/neuralese/info")
    require(info["native_state"]["checkpoint_sha256"] == ci["native_state"]["checkpoint_sha256"], "checkpoint mismatch")
    require("decision.head" in info.get("capabilities", []), "decision head unavailable")
    health = cpu("/v1/natlang/compile-site/health")
    require(all(health.get(k) for k in ("hasBasis", "hasWriter", "hasQueryProjector", "hasScopedKb", "hasSeedKb")), "compiler incomplete")
    compiled = cpu("/v1/natlang/compile-site", {"site_id": "qualification-site", "header": a.header,
        "messages": [{"role": "system", "content": "Answer the task."}, {"role": "user", "content": a.header}],
        "scopes": ["natlang:global"]})
    adapter = compiled["adapterId"]
    state = compiled["nativeStateId"]
    require(adapter.startswith("nnt1_") and state.startswith("nzs1_"), "compiler did not produce native artifacts")
    response = gpu("/v1/chat/completions", {"model": a.model, "messages": [
        {"role": "system", "content": "Answer the task."},
        {"role": "user", "content": [{"type": "native_state", "id": state}]}],
        "max_tokens": 16, "temperature": 0.0,
        "x_natlang_adapters": [{"id": adapter, "scale": 1.0}],
        "x_natlang_native_state_modes": {state: "same-base-adapter-state"}})
    require(any(r.get("id") == state and r.get("mode") == "same-base-adapter-state"
                for r in response["native_state"]["imports"]), "native import not observed")
    require(response["choices"][0]["message"]["role"] == "assistant", "no generated answer")
    print("PASS: release identity, compiler availability, decision capability, cross-service native import and generation")


if __name__ == "__main__":
    main()
