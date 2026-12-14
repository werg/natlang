"""CPU-only checks; GPU/R2 conformance is a separate live gate."""
import argparse
import io
import json
import tempfile
import unittest
from pathlib import Path
from artifacts import artifact_key, digest, relative, stage
from deploy import plan

class Body(io.BytesIO):
    def iter_chunks(self, chunk_size):
        while chunk := self.read(chunk_size):
            yield chunk

class Objects:
    def __init__(self, objects):
        self.objects = objects
    def get_object(self, *, Bucket, Key):
        return {"Body": Body(self.objects[Key])}

class Tests(unittest.TestCase):
    def test_paths(self):
        for path in ("../x", "/x", "a/../x", "a//b", "a\\b"):
            with self.assertRaises(ValueError):
                relative(path)
        self.assertEqual(relative("base/config.json"), Path("base/config.json"))
        self.assertEqual(artifact_key("state", "nzs1_" + "a"*52), "state/nzs1_" + "a"*52 + ".safetensors")

    def test_manifest(self):
        import hashlib
        h = lambda b: hashlib.sha256(b).hexdigest()
        payload = {"checkpoint": b"checkpoint", "config": b"config"}
        manifest = {"schema": "natlang.runpod.release/1", "checkpoint": "model.pt", "base": "base",
                    "files": [{"path":"model.pt","key":"checkpoint","sha256":h(payload["checkpoint"])},
                              {"path":"base/config.json","key":"config","sha256":h(payload["config"])}]}
        payload["manifest"] = json.dumps(manifest).encode()
        with tempfile.TemporaryDirectory() as tmp:
            root, _, sha = stage(Objects(payload), "test", "manifest", h(payload["manifest"]), tmp)
            self.assertEqual(digest(root/"model.pt"), sha)
            # Immutable cached blobs are read-only so accidental writes cannot poison shared blobs.
            self.assertEqual((root/"model.pt").stat().st_mode & 0o222, 0)
            # Replace the staged release file with corrupt bytes and verify staging heals it.
            (root/"model.pt").unlink()
            (root/"model.pt").write_bytes(b"bad")
            stage(Objects(payload), "test", "manifest", h(payload["manifest"]), tmp)
            self.assertEqual(digest(root/"model.pt"), sha)
            # Corrupt remote payload on a cold cache must fail SHA verification.
            with tempfile.TemporaryDirectory() as cold:
                bad_payload = {**payload, "checkpoint": b"bad"}
                with self.assertRaises(ValueError):
                    stage(Objects(bad_payload), "test", "manifest", h(payload["manifest"]), cold)

    def test_plan(self):
        a = argparse.Namespace(image="example.invalid/private@sha256:" + "f"*64, registry="private",
            name="natlang", disk=80, mode="pod", cloud="COMMUNITY", gpu="NVIDIA RTX A5000",
            pool="ADA_24", min_workers=0, max_workers=12, requests_per_worker=4, idle_timeout=60, init_timeout=600)
        self.assertEqual(plan(a, {})["cloud"], "COMMUNITY")
        a.mode = "serverless"
        result = plan(a, {})
        self.assertEqual(result["type"], "LOAD_BALANCER")
        self.assertEqual(result["workers"]["min"], 0)
        self.assertEqual(result["workers"]["max"], 12)
        self.assertEqual(result["scaling"]["requestCount"], 4)
        a.image = "latest"
        with self.assertRaises(ValueError):
            plan(a, {})

if __name__ == "__main__":
    unittest.main()
