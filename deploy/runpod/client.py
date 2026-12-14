"""Materialize only client release assets and create a private remote NatLang profile."""
import argparse
import json
import os
import shlex
import tempfile
from pathlib import Path
from urllib.parse import urlsplit
from artifacts import client, stage, relative

def endpoint(value):
    parsed = urlsplit(value)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("use an HTTPS endpoint without embedded credentials or query parameters")
    return value.rstrip("/").removesuffix("/v1")

def profile(url, serverless, model):
    value = {"endpoint": endpoint(url), "model": model, "neuraleseServer": True,
             "batching": {"mode": "server-continuous"}, "apiKeyEnv": "NATLANG_SERVICE_TOKEN"}
    if serverless:
        token = os.environ.get("NATLANG_SERVICE_TOKEN")
        if not token or len(token) < 32:
            raise ValueError("NATLANG_SERVICE_TOKEN must be set")
        # A separate credential authenticates to Runpod; the worker's token is
        # kept only in the explicitly selected private local config file.
        value.update(apiKeyEnv="RUNPOD_INFERENCE_KEY", headers={"x-natlang-token": token})
    return value

def write_config(directory, value):
    directory = Path(directory).resolve()
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = directory / "config.json"
    if target.exists():
        raise ValueError("use a fresh config directory; will not overwrite existing profiles")
    fd, name = tempfile.mkstemp(prefix=".config-", dir=directory)
    try:
        with os.fdopen(fd, "w") as stream:
            json.dump(value, stream, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
        os.link(name, target)
    finally:
        Path(name).unlink(missing_ok=True)
    return directory

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--endpoint", required=True)
    p.add_argument("--compiler", help="separate T3 endpoint")
    p.add_argument("--serverless", action="store_true")
    p.add_argument("--model", default="native-lfm3")
    p.add_argument("--program-weights", help="relative path within the published programs directory")
    p.add_argument("--cache", type=Path, required=True)
    p.add_argument("--config-dir", type=Path, required=True)
    a = p.parse_args()
    root, manifest, _ = stage(client(), os.environ["NATLANG_R2_BUCKET"],
        os.environ["NATLANG_DEPLOY_MANIFEST_KEY"], os.environ["NATLANG_DEPLOY_MANIFEST_SHA256"],
        a.cache, role="client")
    parts = manifest.get("components", {})
    # Full releases default to the integrated endpoint; split pools are optional.
    conf = write_config(a.config_dir, {"defaultProfile": "runpod", "profiles": {"runpod": profile(a.endpoint, a.serverless, a.model)}})
    settings = {"NATLANG_CONFIG_HOME": str(conf), "NATLANG_PROFILE": "runpod", "NATLANG_PREPUBLISHED_WEIGHTS": "1",
                "NATLANG_EXPECTED_RELEASE_SHA256": os.environ["NATLANG_DEPLOY_MANIFEST_SHA256"]}
    if a.compiler or manifest.get("require_full"):
        settings["NATLANG_COMPILE_SITE_URL"] = endpoint(a.compiler or a.endpoint)
    if "prompt_states" in parts:
        settings["NATLANG_NEURALESE_PROMPT_STATES"] = str(root / parts["prompt_states"])
    if a.program_weights:
        if "programs" not in parts:
            p.error("release has no program weights")
        path = root / parts["programs"] / relative(a.program_weights)
        if not path.exists():
            p.error("unknown program release")
        settings["NATLANG_PROGRAM_WEIGHTS"] = str(path)
    # No secret values printed. Set compiler credentials independently.
    for name, value in settings.items():
        print(f"export {name}={shlex.quote(value)}")
    if "programs" in parts:
        print("# Program releases: " + str(root / parts["programs"]))

if __name__ == "__main__":
    main()
