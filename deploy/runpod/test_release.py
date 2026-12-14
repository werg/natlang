"""The complete release contract is testable without GPU, secrets or paid infrastructure."""
import argparse
import hashlib
import io
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from artifacts import stage, validate_sqlite_ranges
from release import COMPONENTS, FULL_REQUIRED, validate, source_identity
from service import actor_command, authorized, normalize_path, ready_for_release, sanitize_error, COMPILER_ROUTES
from deploy import plan
from kb_snapshot import snapshot
from client import profile, write_config
from qualify import resolve_compiler_credentials

class Body(io.BytesIO):
    def iter_chunks(self, chunk_size):
        while chunk := self.read(chunk_size):
            yield chunk

class Objects:
    def __init__(self, objects):
        self.objects = objects
        self.reads = []
    def get_object(self, *, Bucket, Key):
        self.reads.append(Key)
        return {"Body": Body(self.objects[Key])}

def bundle():
    components = {name: COMPONENTS[name][0] for name in FULL_REQUIRED | {"vision_bridge","vision_base","programs","adapter_release"}}
    payload = {"model.pt": b"model", "base/config.json": b"base"}
    markers = {"prompt_states": "result.json", "decision_head":"decision_head.json",
               "adapter_release": "result.json", "programs": "test/result.json", "vision_base":"config.json"}
    for name, dest in components.items():
        path = dest if COMPONENTS[name][1] == "file" else dest + "/" + markers[name]
        payload[path] = name.encode()
    h = lambda b: hashlib.sha256(b).hexdigest()
    manifest = {"schema": "natlang.runpod.release/2", "checkpoint": "model.pt", "base": "base",
                "source": {"natlang":"a"*40, "sglang":"b"*40, "hindsight":"c"*40},
                "components": components, "require_full": True,
                "files": [{"path":path,"key":path,"sha256":h(data)} for path,data in payload.items()]}
    payload["manifest"] = json.dumps(manifest).encode()
    return manifest, payload, h(payload["manifest"])

class Tests(unittest.TestCase):
    def test_selective_materialization_and_shared_blob_cache(self):
        manifest, payload, sha = bundle()
        with tempfile.TemporaryDirectory() as tmp:
            s3 = Objects(payload)
            root, _, _ = stage(s3, "test", "manifest", sha, tmp, role="inference")
            self.assertTrue((root/"decision/decision_head.json").exists())
            self.assertFalse((root/"knowledge/scoped.sqlite").exists())
            self.assertFalse((root/"client/prompt-states/result.json").exists())
            self.assertFalse((root/"compiler/state.pt").exists())
            s3.reads.clear()
            stage(s3, "test", "manifest", sha, tmp, role="compiler")
            self.assertTrue((root/"knowledge/scoped.sqlite").exists())
            self.assertNotIn("model.pt", s3.reads)
            s3.reads.clear()
            stage(s3, "test", "manifest", sha, tmp, role="client")
            self.assertIn("client/prompt-states/result.json", s3.reads)
            self.assertNotIn("model.pt", s3.reads)

    def test_integrated_role_stages_remote_descriptors_not_database_bytes(self):
        manifest, payload, _ = bundle()
        path = manifest["components"]["seed_kb"]
        payload[path] = b"SQLite format 3\x00" + b"x" * 1008
        seed_sha = hashlib.sha256(payload[path]).hexdigest()
        for entry in manifest["files"]:
            if entry["path"] == path:
                entry["sha256"] = seed_sha
                entry["sqlite_ranges"] = {"schema":"hindsight.sqlite-ranges/1", "key":entry["key"],
                    "size":len(payload[path]), "chunk_bytes":4096,
                    "sha256_chunks":[seed_sha]}
        payload["manifest"] = json.dumps(manifest).encode()
        sha = hashlib.sha256(payload["manifest"]).hexdigest()
        with tempfile.TemporaryDirectory() as tmp:
            s3 = Objects(payload)
            root, staged, checkpoint = stage(s3, "test", "manifest", sha, tmp, role="integrated")
            self.assertNotIn(path, s3.reads)
            self.assertTrue((root/"compiler/state.pt").exists())
            self.assertTrue((root/"decision/decision_head.json").exists())
            descriptor = root/staged["components"]["seed_kb"]
            self.assertTrue(descriptor.name.endswith(".r2.json"))
            self.assertEqual(json.loads(descriptor.read_text())["key"], path)
            s3.reads.clear()
            root, author, _ = stage(s3, "test", "manifest", sha, tmp, role="author")
            self.assertIn(path, s3.reads)
            self.assertEqual(author["components"]["seed_kb"], path)
        with self.assertRaises(ValueError):
            validate_sqlite_ranges({"schema": "hindsight.sqlite-ranges/1", "key": path,
                                    "size": 100, "chunk_bytes": 4096, "sha256_chunks": [seed_sha]}, path)
        with self.assertRaises(ValueError):
            validate_sqlite_ranges({"schema": "hindsight.sqlite-ranges/1", "key": path,
                                    "size": 8192, "chunk_bytes": 4096, "sha256_chunks": [seed_sha]}, path)

    def test_manifest_feature_and_provenance_gates(self):
        manifest, payload, _ = bundle()
        source_identity(manifest, manifest["source"])
        with self.assertRaises(ValueError):
            source_identity(manifest, {**manifest["source"], "natlang":"d"*40})
        del manifest["components"]["admission"]
        with self.assertRaises(ValueError):
            validate(manifest, payload)

    def test_role_commands_preserve_native_capabilities(self):
        manifest, _, _ = bundle()
        root = Path("/release")
        gpu = actor_command(root, manifest, "a"*64, "/local", "inference", {})
        self.assertIn("--sglang-shared-basis", gpu)
        self.assertIn("--decision-head", gpu)
        self.assertIn("--adapter-release", gpu)
        self.assertIn("--t3-kb", gpu)
        self.assertIn("--t3-share-sglang-engine", gpu)
        split = actor_command(root, manifest, "a"*64, "/local", "inference", {"NATLANG_COLOCATE_COMPILER":"0"})
        self.assertNotIn("--t3-kb", split)
        cpu = actor_command(root, manifest, "a"*64, "/local", "compiler", {})
        self.assertIn("--t3-kb", cpu)
        self.assertIn("--t3-native-query-projector", cpu)
        self.assertIn("--t3-immutable-kb", cpu)
        self.assertNotIn("--sglang-python", cpu)
        vision = actor_command(root, manifest, "a"*64, "/local", "vision", {})
        self.assertIn("--vision-bridge-strict-sha", vision)
        self.assertEqual(vision[vision.index("--engine")+1], "native")
        del manifest["components"]["vision_bridge"]
        with self.assertRaises(ValueError):
            actor_command(root, manifest, "a"*64, "/local", "vision", {})

    def test_parallel_cpu_deployment(self):
        a = argparse.Namespace(image="example.invalid/private@sha256:" + "f"*64, registry="private",
            name="compiler", disk=100, mode="serverless", cloud="COMMUNITY", gpu="NVIDIA L4",
            pool="ADA_24", min_workers=2, max_workers=12, requests_per_worker=1,
            idle_timeout=60, init_timeout=600, cpu_flavor="cpu5c", vcpus=8)
        result = plan(a, {"NATLANG_SERVICE_ROLE":"compiler"})
        self.assertNotIn("gpu", result)
        self.assertEqual(result["cpu"], [{"id":"cpu5c","vcpuCount":8}])
        self.assertEqual(result["workers"]["max"],12)
        a.mode = "pod"
        self.assertEqual(plan(a, {"NATLANG_SERVICE_ROLE":"compiler"})["cloud"],"SECURE")

    def test_sqlite_snapshot_includes_committed_wal(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = Path(tmp)/"source.sqlite", Path(tmp)/"snapshot.sqlite"
            conn = sqlite3.connect(src)
            try:
                conn.execute("PRAGMA journal_mode=WAL")
                conn.execute("CREATE TABLE records (id INTEGER)")
                conn.execute("INSERT INTO records VALUES (1)")
                conn.commit()
                snapshot(src, dst)
                conn.execute("INSERT INTO records VALUES (2)")
                conn.commit()
                with sqlite3.connect(dst.as_uri()+"?mode=ro&immutable=1", uri=True) as db:
                    self.assertEqual(db.execute("SELECT id FROM records").fetchall(),[(1,)])
                with self.assertRaises(ValueError):
                    snapshot(src, dst)
            finally:
                conn.close()

    def test_private_profile(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"NATLANG_SERVICE_TOKEN":"x"*40}):
            p = profile("https://example.invalid/v1",True,"native-lfm3")
            self.assertTrue(p["neuraleseServer"])
            self.assertEqual(p["apiKeyEnv"],"RUNPOD_INFERENCE_KEY")
            self.assertEqual(p["headers"]["x-natlang-token"],"x"*40)
            directory = write_config(tmp, {"profiles":{"runpod":p}})
            self.assertEqual((directory/"config.json").stat().st_mode & 0o777, 0o600)
            with self.assertRaises(ValueError):
                write_config(tmp, {})
            with self.assertRaises(ValueError):
                profile("https://username:secret@example.invalid",False,"m")

    def test_gateway_auth_routing_and_readiness_gates(self):
        token = "s" * 40
        req = lambda headers: argparse.Namespace(headers=headers, app={"token": token})
        self.assertTrue(authorized(req({"X-Natlang-Token": token})))
        self.assertTrue(authorized(req({"Authorization": "Bearer " + token})))
        self.assertTrue(authorized(req({"Authorization": "bearer " + token})))
        self.assertFalse(authorized(req({"Authorization": token})))
        self.assertFalse(authorized(req({})))
        self.assertEqual(normalize_path("/v1//compiler/support/record/"), "/v1/compiler/support/record")
        self.assertTrue(normalize_path("/v1/compiler/support/record/").endswith(("/support/record", "/reload-kb")))
        self.assertNotIn(normalize_path("/v1/natlang/compile-site-evil"), COMPILER_ROUTES)
        with patch.dict(os.environ, {"NATLANG_SERVICE_TOKEN": token}):
            sanitized = sanitize_error(RuntimeError(f"boom {token}"))
            self.assertNotIn(token, sanitized)
            self.assertIn("<redacted>", sanitized)
        release_info = {
            "role": "inference",
            "compiler_colocated": True,
            "checkpoint_sha256": "a" * 64,
            "components": sorted(FULL_REQUIRED),
            "require_full": True,
        }
        info = {
            "native_state": {"enabled": True, "checkpoint_sha256": "a" * 64},
            "capabilities": ["decision.head", "compiler.compile-site"],
            "rl_policy_binding": {"serving_engine": {"shared_basis_slots": 8}},
            "compile_site": {
                "compilerSha": "b" * 64, "policySha": "a" * 64,
                "hasBasis": True, "hasWriter": True, "hasQueryProjector": True,
                "hasScopedKb": True, "hasSeedKb": True,
            },
        }
        self.assertTrue(ready_for_release(info, release_info))
        info["compile_site"]["hasQueryProjector"] = False
        self.assertFalse(ready_for_release(info, release_info))
        # Integrated qualification inherits RUNPOD_INFERENCE_KEY when compiler matches inference.
        env = {"NATLANG_SERVICE_TOKEN": token, "RUNPOD_INFERENCE_KEY": "rp-key"}
        inf, comp, t, gk, ct, ck = resolve_compiler_credentials(
            "https://gpu.example.invalid/v1", None, env)
        self.assertEqual(inf, comp)
        self.assertEqual(ck, "rp-key")
        _, _, _, _, _, split_ck = resolve_compiler_credentials(
            "https://gpu.example.invalid/v1", "https://cpu.example.invalid/v1", env)
        self.assertIsNone(split_ck)

if __name__ == "__main__":
    unittest.main()
