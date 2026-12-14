"""Publish a trusted checkpoint and its exact base snapshot to a private R2 bucket."""
import argparse
import json
import os
from pathlib import Path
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
    for name, f in files:
        relative(name)
        sha = digest(f)
        key = f"{prefix}/blobs/{sha}"
        manifest["files"].append({"path": name, "key": key, "sha256": sha})
        if s3:
            # Multipart upload for full training checkpoints; content hash verified at boot.
            s3.upload_file(str(f), bucket, key)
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
