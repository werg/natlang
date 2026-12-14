"""Apply verified support through the canonical T3 writer, outside serving replicas.

Run on the private CPU image with a persistent writable authoring DB and
an explicitly selected release. Publish the resulting SQLite backup as a new
release after reviewing admissions; no inference worker mutates a snapshot.
"""
import argparse
import contextlib
import fcntl
import json
import os
import tempfile
from pathlib import Path
from artifacts import client, stage
from release import source_identity
from kb_snapshot import snapshot

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache", required=True, type=Path)
    p.add_argument("--authoring-db", required=True, type=Path)
    p.add_argument("--records", required=True, type=Path, help="reviewed support/record JSONL bodies")
    p.add_argument("--snapshot", required=True, type=Path)
    p.add_argument("--apply", action="store_true")
    args = p.parse_args()
    if not args.apply:
        print("Plan only: apply reviewed support to a separate SQLite authoring DB, then snapshot")
        return
    root, manifest, sha = stage(client(), os.environ["NATLANG_R2_BUCKET"],
        os.environ["NATLANG_DEPLOY_MANIFEST_KEY"], os.environ["NATLANG_DEPLOY_MANIFEST_SHA256"],
        args.cache, role="compiler")
    source_identity(manifest, json.loads((Path(__file__).parent/"image-source.json").read_text()))
    parts = manifest["components"]
    for required in ("compiler", "scoped_kb", "admission"):
        if required not in parts:
            raise ValueError(f"authoring requires {required}")
    db = args.authoring_db.resolve()
    # Never open the content-addressed input as writable.
    if db.is_relative_to(args.cache.resolve()) or args.snapshot.resolve().is_relative_to(args.cache.resolve()):
        raise ValueError("authoring database and output snapshot must be outside the release cache")
    db.parent.mkdir(parents=True, exist_ok=True)
    with (db.parent/(db.name+".author.lock")).open("a") as lock, tempfile.TemporaryDirectory() as work:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        work = Path(work)
        writer = parts.get("writer_snapshot")
        if writer:
            snapshots = work/"hf-hub"/"models--perplexity-ai--pplx-embed-v2-late-0.6b"/"snapshots"
            snapshots.mkdir(parents=True)
            for revision in (root/writer).iterdir():
                if revision.is_dir():
                    (snapshots/revision.name).symlink_to(revision.resolve(), target_is_directory=True)
            os.environ["HF_HUB_CACHE"] = str(work/"hf-hub")
        os.environ["HF_HUB_OFFLINE"] = "1"
        import torch
        from r2_store import R2Store
        from natlang_neuralese.compiler.t3_server import CompiledSiteService, load_t3_kb_and_projector, record_verified_support_from_body
        from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig
        from natlang_neuralese.serve import load_native_engine
        if not db.exists():
            snapshot(root/parts["scoped_kb"], db)
        # Existing authoring DBs are intentionally not overwritten.
        state = root/parts["compiler"]
        config = CompiledSiteConfig.from_dict(torch.load(state, map_location="cpu", weights_only=False)["config"])
        kb, projector = load_t3_kb_and_projector(scoped_kb_path=db, kb_admission_rows=root/parts["admission"],
            native_query_projector_path=(root/parts["query_projector"] if "query_projector" in parts else None),
            key_dim=config.key_dim, value_dim=config.value_dim, index="ivf", device="cpu")
        store = R2Store(work/"native-store")
        with contextlib.ExitStack() as cleanup:
            cleanup.callback(store.close)
            engine = load_native_engine(str(root/manifest["checkpoint"]), base=str(root/manifest["base"]),
                                        device="cpu", training_state=False, store=store)
            service = CompiledSiteService.from_t2_state(state_path=state, engine=engine, store=store,
                policy_sha=sha, release_root=work/"compiled", scoped_kb=kb,
                native_query_projector=projector, device="cpu", allow_kb_writes=True,
                writer_snapshot=root/writer if writer else None)
            cleanup.callback(lambda: service.compiler.scoped_kb.close())
            cleanup.callback(service.close)
            count = written = 0
            with args.records.open() as stream:
                for line in stream:
                    if not line.strip():
                        continue
                    body = json.loads(line)
                    if not body.get("record_id") or (body.get("rule_id") and body.get("revision") is None):
                        raise ValueError("reviewed support needs a stable record_id and explicit rule revision")
                    result = record_verified_support_from_body(service, body)
                    count += 1
                    written += int(bool(result.get("kbWritten")))
        sha = snapshot(db, args.snapshot)
        print(json.dumps({"records": count, "written": written, "snapshot": str(args.snapshot), "sha256": sha}))

if __name__ == "__main__":
    main()
