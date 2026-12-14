"""Verified boot artifacts and an immutable, private S3/R2 object namespace."""
import hashlib
import fcntl
import json
import errno
import os
import re
import shutil
import tempfile
import threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from release import selected, validate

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

def validate_sqlite_ranges(ranges, expected_key):
    """Validate a range-backed SQLite descriptor against hindsight.sqlite-ranges/1."""
    if not isinstance(ranges, dict) or ranges.get("schema") != "hindsight.sqlite-ranges/1":
        raise ValueError("unsupported remote SQLite descriptor schema")
    if ranges.get("key") != expected_key:
        raise ValueError("remote SQLite key differs from release inventory")
    size = ranges.get("size")
    chunk_bytes = ranges.get("chunk_bytes")
    hashes = ranges.get("sha256_chunks")
    if (type(size) is not int or size < 512 or type(chunk_bytes) is not int
            or not 4096 <= chunk_bytes <= 8 * 1024 * 1024 or not isinstance(hashes, list)
            or len(hashes) != (size + chunk_bytes - 1) // chunk_bytes
            or any(not isinstance(h, str) or not SHA.fullmatch(h) for h in hashes)):
        raise ValueError("malformed remote SQLite range inventory")
    return ranges

def stage(s3, bucket, key, manifest_sha, cache, *, role="all"):
    """Only trusted, hash-pinned manifests may select executable checkpoints."""
    store = Path(cache)
    cache = store / "releases" / require_sha(manifest_sha)
    cache.mkdir(parents=True, exist_ok=True)
    manifest_path = cache / ".release.json"
    if not manifest_path.is_file() or digest(manifest_path) != manifest_sha:
        download(s3, bucket, key, manifest_path, manifest_sha)
    manifest = json.loads(manifest_path.read_text())
    if manifest.get("schema") not in ("natlang.runpod.release/1", "natlang.runpod.release/2"):
        raise ValueError("unsupported release schema")
    seen = {}
    for entry in manifest["files"]:
        path = relative(entry["path"])
        if str(path) == ".release.json" or str(path) in seen:
            raise ValueError("duplicate or reserved release path")
        sha = require_sha(entry["sha256"])
        seen[str(path)] = sha
    checkpoint = str(relative(manifest["checkpoint"]))
    relative(manifest["base"])
    validate(manifest, seen)
    # Refuse path-prefix collisions before any downloads.
    for name in seen:
        if any(str(parent) in seen for parent in Path(name).parents):
            raise ValueError("file and directory path collision")
    # The descriptor is generated from the hash-verified release manifest, not
    # from mutable S3 metadata. SQLite validates every fetched byte range.
    remote_paths = {}
    remote_lock = threading.Lock()
    kb_names = {manifest.get("components", {}).get(n): n for n in ("scoped_kb", "seed_kb")}
    def fetch(entry):
        path = cache / relative(entry["path"])
        ranges = entry.get("sqlite_ranges")
        if ranges is not None and entry["path"] in kb_names and role not in ("all", "author"):
            validate_sqlite_ranges(ranges, entry["key"])
            descriptor = path.with_suffix(".r2.json")
            descriptor.parent.mkdir(parents=True, exist_ok=True)
            data = json.dumps(ranges, sort_keys=True, separators=(",", ":")).encode()
            fd, scratch = tempfile.mkstemp(dir=descriptor.parent, prefix=".ranges-")
            try:
                with os.fdopen(fd, "wb") as stream:
                    stream.write(data)
                    stream.flush()
                    os.fsync(stream.fileno())
                os.chmod(scratch, 0o444)
                os.replace(scratch, descriptor)
            finally:
                Path(scratch).unlink(missing_ok=True)
            with remote_lock:
                remote_paths[kb_names[entry["path"]]] = str(descriptor.relative_to(cache))
            return
        sha = entry["sha256"]
        if path.is_file() and digest(path) == sha:
            return
        blob = store / "blobs" / sha
        blob.parent.mkdir(parents=True, exist_ok=True)
        # Multiple processes on the same NVMe share each immutable object.
        # Only identical downloads are serialized, not independent shards.
        with (blob.parent / (sha + ".lock")).open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if not blob.is_file() or digest(blob) != sha:
                download(s3, bucket, entry["key"], blob, sha)
            # Keep immutable blobs read-only so hardlinked release files cannot
            # mutate the shared content-addressed cache in place.
            os.chmod(blob, 0o444)
            path.parent.mkdir(parents=True, exist_ok=True)
            fd, scratch = tempfile.mkstemp(dir=path.parent, prefix=".link-")
            os.close(fd)
            try:
                Path(scratch).unlink()
                try:
                    os.link(blob, scratch)
                except OSError as error:
                    if error.errno != errno.EXDEV:
                        raise
                    shutil.copyfile(blob, scratch)
                    os.chmod(scratch, 0o444)
                os.replace(scratch, path)
            finally:
                Path(scratch).unlink(missing_ok=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(fetch, (e for e in manifest["files"] if selected(manifest, e["path"], role))))
    if remote_paths:
        manifest = {**manifest, "components": {**manifest["components"], **remote_paths}}
    return cache, manifest, seen[checkpoint]

def artifact_key(prefix, ident):
    if not ARTIFACT.fullmatch(ident):
        raise ValueError("invalid native artifact ID")
    return f"{prefix.rstrip('/')}/{ident}.safetensors"
