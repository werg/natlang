"""Publish a trusted checkpoint and its exact base snapshot to a private R2 bucket."""
import argparse
import json
import os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import tempfile
from artifacts import client, digest, relative

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--checkpoint", type=Path, required=True)
    p.add_argument("--base", type=Path, required=True)
    p.add_argument("--prefix", required=True)
    p.add_argument("--apply", action="store_true")
    args = p.parse_args()
    prefix = args.prefix.strip("/")
    if not prefix or not args.checkpoint.is_file() or not args.base.is_dir():
        p.error("checkpoint, base snapshot and private release prefix required")
    files = [("checkpoint.pt", args.checkpoint)]
    files += [(str(Path("base") / f.relative_to(args.base)), f)
              for f in sorted(args.base.rglob("*")) if f.is_file() and ".git" not in f.relative_to(args.base).parts]
    manifest = {"schema": "natlang.runpod.release/1", "checkpoint": "checkpoint.pt", "base": "base", "files": []}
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
        return {"path": name, "key": key, "sha256": sha}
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
