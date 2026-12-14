"""Publish a trusted checkpoint and its exact base snapshot to a private R2 bucket."""
import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import tempfile
from artifacts import client, digest, relative
from release import COMPONENTS, component_files, validate

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--checkpoint", type=Path, required=True)
    p.add_argument("--base", type=Path, required=True)
    p.add_argument("--prefix", required=True)
    p.add_argument("--component", action="append", default=[], metavar="NAME=PATH",
                   help="repeat for compiler, scoped_kb, admission, seed_kb, query_projector, shared_basis, decision_head, adapter_release, prompt_states, programs, vision_bridge, vision_base, writer_snapshot")
    p.add_argument("--require-full", action="store_true", help="refuse incomplete learned text-serving bundles")
    p.add_argument("--kb-storage", choices=("r2", "local"), default="r2", help="range-backed SQLite or full local snapshot")
    p.add_argument("--apply", action="store_true")
    args = p.parse_args()
    prefix = args.prefix.strip("/")
    if not prefix or not args.checkpoint.is_file() or not args.base.is_dir():
        p.error("checkpoint, base snapshot and private release prefix required")
    files = [("checkpoint.pt", args.checkpoint)]
    files += [(str(Path("base") / f.relative_to(args.base)), f)
              for f in sorted(args.base.rglob("*")) if f.is_file() and ".git" not in f.relative_to(args.base).parts]
    root = Path(__file__).resolve().parents[2]
    source = {"natlang": subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip(),
              "sglang": json.loads((root/"training/neuralese/sglang-fork.json").read_text())["commit"],
              "hindsight": json.loads((root/"deploy/runpod/hindsight-pin.json").read_text())["commit"]}
    parts = {}
    for value in args.component:
        name, sep, path = value.partition("=")
        if not sep or name not in COMPONENTS or name in parts:
            p.error(f"unknown or duplicate component: {name}")
        parts[name] = COMPONENTS[name][0]
        files.extend(component_files(name, path))
    manifest = {"schema": "natlang.runpod.release/2", "checkpoint": "checkpoint.pt", "base": "base",
                "files": [], "components": parts, "source": source, "require_full": args.require_full}
    paths = [name for name, _ in files]
    if len(set(paths)) != len(paths):
        p.error("duplicate bundle paths")
    validate(manifest, set(paths))
    s3 = client() if args.apply else None
    bucket = os.environ.get("NATLANG_R2_BUCKET")
    def publish(item):
        name, f = item
        relative(name)
        sha = digest(f)
        key = f"{prefix}/blobs/{sha}"
        if s3:
            # Each immutable key is the SHA of these exact bytes. Independent
            # files can upload simultaneously with bounded multipart concurrency.
            from boto3.s3.transfer import TransferConfig
            from botocore.exceptions import ClientError
            try:
                head = s3.head_object(Bucket=bucket, Key=key)
            except ClientError as error:
                if error.response["Error"]["Code"] not in ("404", "NotFound", "NoSuchKey"):
                    raise
                head = {}
            if head.get("Metadata", {}).get("sha256") != sha or head.get("ContentLength") != f.stat().st_size:
                s3.upload_file(str(f), bucket, key, ExtraArgs={"Metadata": {"sha256": sha}},
                               Config=TransferConfig(max_concurrency=2))
        result = {"path": name, "key": key, "sha256": sha}
        if args.kb_storage == "r2" and name in (COMPONENTS["scoped_kb"][0], COMPONENTS["seed_kb"][0]):
            size = f.stat().st_size
            if size < 512:
                raise ValueError(f"SQLite snapshot {name} is unexpectedly small ({size} bytes)")
            chunk_bytes = 256 * 1024
            hashes = []
            whole = hashlib.sha256()
            with f.open("rb") as stream:
                while chunk := stream.read(chunk_bytes):
                    hashes.append(hashlib.sha256(chunk).hexdigest())
                    whole.update(chunk)
            if whole.hexdigest() != sha or f.stat().st_size != size:
                raise ValueError("SQLite snapshot changed during publication")
            result["sqlite_ranges"] = {"schema": "hindsight.sqlite-ranges/1", "key": key,
                "size": size, "chunk_bytes": chunk_bytes, "sha256_chunks": hashes}
        return result
    with ThreadPoolExecutor(max_workers=4) as pool:
        manifest["files"] = list(pool.map(publish, files))
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "manifest.json"
        path.write_text(json.dumps(manifest, sort_keys=True, separators=(",", ":")))
        sha = digest(path)
        key = f"{prefix}/manifests/{sha}.json"
        if s3:
            s3.upload_file(str(path), bucket, key)
        print(json.dumps({"NATLANG_DEPLOY_MANIFEST_KEY": key, "NATLANG_DEPLOY_MANIFEST_SHA256": sha,
                          "files": len(files), "published": bool(s3)}, indent=2))

if __name__ == "__main__":
    main()
