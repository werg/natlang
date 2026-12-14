"""Verified boot artifacts and an immutable, private S3/R2 object namespace."""
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

SHA = re.compile(r"[0-9a-f]{64}")
ARTIFACT = re.compile(r"(?:nzs1|nnt1)_[a-z2-7]{52}")

def digest(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def require_sha(value):
    if not isinstance(value, str) or not SHA.fullmatch(value):
        raise ValueError("expected lowercase SHA-256")
    return value

def relative(value):
    if not isinstance(value, str) or not value or any(p in ("", ".", "..") for p in value.split("/")) or "\\" in value:
        raise ValueError("unsafe manifest path")
    return Path(value)

def client():
    import boto3
    from botocore.config import Config
    return boto3.client("s3", endpoint_url=os.environ["NATLANG_R2_ENDPOINT"],
                        region_name="auto", config=Config(retries={"mode": "standard", "max_attempts": 4}, max_pool_connections=64))

def download(s3, bucket, key, destination, expected=None):
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix=".download-", dir=destination.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            body = s3.get_object(Bucket=bucket, Key=key)["Body"]
            try:
                for chunk in body.iter_chunks(chunk_size=1024 * 1024):
                    stream.write(chunk)
            finally:
                body.close()
            stream.flush()
            os.fsync(stream.fileno())
        if expected is not None and digest(name) != require_sha(expected):
            raise ValueError("artifact SHA-256 mismatch")
        os.replace(name, destination)
    finally:
        Path(name).unlink(missing_ok=True)

def stage(s3, bucket, key, manifest_sha, cache):
    """Only trusted, hash-pinned manifests may select executable checkpoints."""
    cache = Path(cache) / require_sha(manifest_sha)
    cache.mkdir(parents=True, exist_ok=True)
    manifest_path = cache / ".release.json"
    download(s3, bucket, key, manifest_path, manifest_sha)
    manifest = json.loads(manifest_path.read_text())
    if manifest.get("schema") != "natlang.runpod.release/1":
        raise ValueError("unsupported release schema")
    seen = {}
    for entry in manifest["files"]:
        path = relative(entry["path"])
        if str(path) == ".release.json" or str(path) in seen:
            raise ValueError("duplicate or reserved release path")
        sha = require_sha(entry["sha256"])
        seen[str(path)] = sha
    def fetch(entry):
        path = cache / relative(entry["path"])
        sha = entry["sha256"]
        if not path.is_file() or digest(path) != sha:
            download(s3, bucket, entry["key"], path, sha)
    # Independent model shards and tokenizer files can hydrate concurrently.
    # Check all paths before starting any transfers.
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(fetch, manifest["files"]))
    checkpoint = str(relative(manifest["checkpoint"]))
    base = str(relative(manifest["base"]))
    if checkpoint not in seen or not any(p.startswith(base + "/") for p in seen):
        raise ValueError("release must bind checkpoint and base snapshot")
    return cache, manifest, seen[checkpoint]

def artifact_key(prefix, ident):
    if not ARTIFACT.fullmatch(ident):
        raise ValueError("invalid native artifact ID")
    return f"{prefix.rstrip('/')}/{ident}.safetensors"
