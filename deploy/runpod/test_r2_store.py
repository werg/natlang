"""Exercise true parallelism, replica independence, and owner CAS without a GPU."""
import hashlib
import io
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import torch
from botocore.exceptions import ClientError
from natlang_neuralese.model.state_block import NativeStateBlock
from natlang_neuralese.serve.store import encode_native_state
from r2_store import R2Store

def error(code):
    return ClientError({"Error": {"Code": code}}, "fake-s3")

class Body(io.BytesIO):
    def iter_chunks(self, chunk_size):
        while chunk := self.read(chunk_size):
            yield chunk

class FakeR2:
    """Atomic condition evaluation, isolated worker filesystems, controllable races."""
    def __init__(self):
        self.objects = {}
        self.lock = threading.Lock()
        self.upload_barrier = None
        self.owner_read_barrier = None
        self.owner_reads = 0

    def get_object(self, *, Bucket, Key):
        with self.lock:
            item = self.objects.get(Key)
            race = "/owners/" in Key and self.owner_reads < 2 and self.owner_read_barrier
            if race:
                self.owner_reads += 1
        if race:
            self.owner_read_barrier.wait(timeout=10)
        if item is None:
            raise error("NoSuchKey")
        return {"Body": Body(item[0]), "ETag": item[1]}

    def head_object(self, *, Bucket, Key):
        with self.lock:
            if Key not in self.objects:
                raise error("NoSuchKey")
            data, etag, meta = self.objects[Key]
        return {"ContentLength": len(data), "ETag": etag, "Metadata": meta}

    def put_object(self, *, Bucket, Key, Body, IfMatch=None, IfNoneMatch=None, Metadata=None, **kw):
        if self.upload_barrier and "/artifacts/" in Key:
            self.upload_barrier.wait(timeout=10)
        data = Body.read() if hasattr(Body, "read") else bytes(Body)
        etag = '"' + hashlib.sha256(data).hexdigest() + '"'
        with self.lock:
            old = self.objects.get(Key)
            if (IfNoneMatch == "*" and old is not None) or (IfMatch and (old is None or old[1] != IfMatch)):
                raise error("PreconditionFailed")
            self.objects[Key] = (data, etag, Metadata or {})
        return {"ETag": etag}

def block(text):
    return NativeStateBlock(
        text=text, token_ids=torch.tensor([11, 12], dtype=torch.int64),
        tokenizer_fingerprint="1" * 64, checkpoint_sha256="2" * 64,
        embedding_weight_sha256="3" * 64,
        embeddings=torch.tensor([[.1,.2],[.3,.4]], dtype=torch.bfloat16),
        positions=torch.tensor([7,8], dtype=torch.int64),
        layers=({"kind":"attention","raw_k":torch.ones((2,1,2),dtype=torch.float16),
                 "v":torch.zeros((2,1,2),dtype=torch.float16)},
                {"kind":"finite_convolution","gated_inputs":torch.ones((2,3),dtype=torch.float32)}),
        architecture="fixture")

class ParallelTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.s3 = FakeR2()
        self.writer = R2Store(Path(self.temp.name)/"writer", s3=self.s3, bucket="test", prefix="state")
        self.reader = R2Store(Path(self.temp.name)/"reader", s3=self.s3, bucket="test", prefix="state")

    def tearDown(self):
        self.writer.close()
        self.reader.close()
        self.temp.cleanup()

    def test_independent_artifacts_upload_concurrently(self):
        self.s3.upload_barrier = threading.Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            records = list(pool.map(self.writer.put_native_state, [block("first"), block("second")]))
        self.s3.upload_barrier = None
        self.assertNotEqual(records[0].id, records[1].id)
        for record in records:
            self.assertEqual(encode_native_state(self.reader.get_native_state(record.id).block),
                             encode_native_state(record.block))
        self.assertFalse((self.writer.directory/"store.sqlite").exists())
        self.assertFalse((self.writer.directory/"store.lock").exists())

    def test_concurrent_replicas_publish_same_state(self):
        self.s3.upload_barrier = threading.Barrier(2)
        item = block("same")
        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(self.writer.put_native_state, item)
            b = pool.submit(self.reader.put_native_state, item)
            self.assertEqual(a.result().id, b.result().id)
        self.s3.upload_barrier = None
        self.assertEqual(sum("/artifacts/" in k for k in self.s3.objects), 1)

    def test_owner_cas_merges_parallel_holds(self):
        a = self.writer.put_native_state(block("a"))
        b = self.reader.put_native_state(block("b"))
        self.s3.owner_read_barrier = threading.Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(self.writer.hold, "same-owner", [a.id])
            two = pool.submit(self.reader.hold, "same-owner", [b.id])
            one.result()
            two.result()
        value, _ = self.reader._owner_read("same-owner")
        self.assertEqual(set(value["holds"]), {a.id,b.id})
        self.writer.pin(a.id, "same-owner")
        self.reader.collect(set(), "same-owner")
        value, _ = self.writer._owner_read("same-owner")
        self.assertEqual(value["holds"], [a.id])
        self.assertTrue(self.reader.contains(b.id))  # no unsafe online physical GC

    def test_corruption_rejected_on_fresh_replica(self):
        record = self.writer.put_native_state(block("corrupt"))
        key = self.writer._key(record.id)
        data, etag, meta = self.s3.objects[key]
        self.s3.objects[key] = (data[:-1] + bytes([data[-1]^1]), etag, meta)
        with self.assertRaises(ValueError):
            self.reader.get_native_state(record.id)
        self.assertFalse(self.reader._path(record.id).exists())

    def test_unknown_and_kind_mismatch_match_tensor_store_contract(self):
        record = self.writer.put_native_state(block("valid"))
        # Cached local artifact file is immutable/read-only.
        self.assertEqual(self.writer._path(record.id).stat().st_mode & 0o222, 0)
        self.assertFalse(self.reader.contains("not-a-valid-id"))
        self.assertIsNone(self.reader.get_native_state("not-a-valid-id"))
        self.assertIsNone(self.reader.get_native_tensor_artifact("not-a-valid-id"))
        with self.assertRaises(ValueError):
            self.reader.get_native_tensor_artifact(record.id)
        with self.assertRaises(ValueError):
            self.reader.get_native_state("nnt1_" + "a" * 52)
        with self.assertRaises(KeyError):
            self.reader.pin("not-a-valid-id", "owner-x")
        # Unknown IDs in hold/collect are ignored just like TensorStore.
        self.reader.hold("owner-x", [record.id, "not-a-valid-id", "nzs1_" + "a" * 52])
        value, _ = self.reader._owner_read("owner-x")
        self.assertEqual(value["holds"], [record.id])
        self.reader.collect({"not-a-valid-id"}, "owner-x")
        value, _ = self.reader._owner_read("owner-x")
        self.assertEqual(value["holds"], [])

if __name__ == "__main__":
    unittest.main()
