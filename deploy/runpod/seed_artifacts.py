"""Publish exact native objects once, outside GPU startup and HTTP gateway limits."""
import argparse
import os
import tempfile
from pathlib import Path
from artifacts import client, stage

def seed(root):
    from r2_store import R2Store
    from natlang_neuralese.tune.archive_links import read_archive
    paths = {}
    for suffix in ("nzs", "nnt"):
        for path in sorted(Path(root).rglob("*." + suffix)):
            if path.stem in paths:
                # Duplicate copies must really be identical.
                from artifacts import digest
                if digest(paths[path.stem]) != digest(path):
                    raise ValueError(f"duplicate archive object differs: {path.stem}")
            else:
                paths[path.stem] = path
    if not paths:
        return 0
    with tempfile.TemporaryDirectory(prefix="native-seed-") as directory:
        store = R2Store(directory)
        try:
            def payloads():
                for ident, path in paths.items():
                    body, _ = read_archive(path)
                    yield ident, body
            ids = store.put_native_archive_payloads(payloads(), bounded=True)
            return len(ids)
        finally:
            store.close()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    root, manifest, _ = stage(client(), os.environ["NATLANG_R2_BUCKET"],
        os.environ["NATLANG_DEPLOY_MANIFEST_KEY"], os.environ["NATLANG_DEPLOY_MANIFEST_SHA256"],
        args.cache, role="client")
    if args.apply:
        print(f"Published {seed(root / 'client')} verified native artifacts")
    else:
        print("Plan only: add --apply to publish the client release's verified native artifacts")

if __name__ == "__main__":
    main()
