"""Parallel content-addressed serving store.

R2 is the authority for immutable artifacts. No SQLite database, global file lock,
or session affinity is involved. Distinct artifact IDs have independent local
locks; owner metadata uses R2 conditional writes, not replica-local state.
"""
import contextlib
import hashlib
import json
import os
import random
import tempfile
import threading
import time
import weakref
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from botocore.exceptions import ClientError
from natlang_neuralese.serve.store import (
    DEFAULT_RESIDENT_BYTES, NativeStateRecord, NativeTensorRecord, TensorStore,
    read_native_state_file, write_native_state_file,
)
from natlang_neuralese.model.native_artifact import (
    decode_native_tensor_artifact, encode_native_tensor_artifact,
)
from artifacts import ARTIFACT, artifact_key, client, digest, download

MISSING = {"NoSuchKey", "404", "NotFound"}
CONFLICT = {"PreconditionFailed", "412", "ConditionalRequestConflict", "409", "Conflict"}

def code(error):
    return error.response["Error"]["Code"]

class R2Store(TensorStore):
    # Reuse the common archive/derivation admission logic, not the local
    # SQLite implementation. Every public storage operation has its own path.
    def __init__(self, directory, *, s3=None, bucket=None, prefix=None):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.resident_bytes = DEFAULT_RESIDENT_BYTES  # bounded archive staging
        self.s3 = s3 if s3 is not None else client()
        self.bucket = bucket or os.environ["NATLANG_R2_BUCKET"]
        self.prefix = (prefix or os.environ["NATLANG_R2_STATE_PREFIX"]).strip("/")
        if not self.prefix:
            raise ValueError("a dedicated private state prefix is required")
        self._locks = weakref.WeakValueDictionary()
        self._index_lock = threading.Lock()
        self._files = OrderedDict()
        self._io = ThreadPoolExecutor(max_workers=8, thread_name_prefix="native-r2")

    def _key(self, ident):
        return artifact_key(self.prefix + "/artifacts", ident)

    def _id_lock(self, ident):
        if not isinstance(ident, str) or not ARTIFACT.fullmatch(ident):
            raise ValueError("invalid native artifact ID")
        with self._index_lock:
            lock = self._locks.get(ident)
            if lock is None:
                lock = threading.RLock()
                self._locks[ident] = lock
            return lock

    @contextlib.contextmanager
    def _scratch(self):
        fd, tmp = tempfile.mkstemp(dir=self.directory, prefix=".artifact-")
        os.close(fd)
        try:
            yield Path(tmp)
        finally:
            Path(tmp).unlink(missing_ok=True)

    def _publish(self, ident, path):
        key = self._key(ident)
        sha = digest(path)
        # Native objects are normally small; reject objects beyond single PUT
        # rather than silently publishing a partial or nonconditional upload.
        size = path.stat().st_size
        if size > 5_000_000_000:
            raise ValueError("native artifact exceeds single-object upload limit")
        with path.open("rb") as stream:
            try:
                self.s3.put_object(Bucket=self.bucket, Key=key, Body=stream,
                                   ContentLength=size, Metadata={"sha256": sha}, IfNoneMatch="*")
            except ClientError as error:
                if code(error) not in CONFLICT:
                    raise
                head = self.s3.head_object(Bucket=self.bucket, Key=key)
                if head.get("Metadata", {}).get("sha256") != sha or head["ContentLength"] != size:
                    raise ValueError("remote artifact collision") from error

    def _install(self, ident, source):
        # Caller holds only this artifact's lock. Acknowledgment follows the
        # durable remote write. Independent IDs do not serialize here.
        target = self._path(ident)
        if target.is_file():
            if digest(target) != digest(source):
                raise ValueError("local artifact collision")
            return target
        self._publish(ident, source)
        target.parent.mkdir(parents=True, exist_ok=True)
        os.chmod(source, 0o444)
        os.replace(source, target)
        return target

    def _verify_tensor(self, path, ident):
        artifact, actual = decode_native_tensor_artifact(path.read_bytes())
        if actual != ident:
            raise ValueError("native tensor content ID mismatch")
        from natlang_neuralese.model.native_derivative_contract import verify_derivative_gradient_origin
        verify_derivative_gradient_origin(self, artifact)
        return NativeTensorRecord(ident, artifact)

    def _fetch(self, ident):
        target = self._path(ident)
        if target.is_file():
            return target
        with self._scratch() as tmp:
            try:
                download(self.s3, self.bucket, self._key(ident), tmp)
            except ClientError as error:
                if code(error) in MISSING:
                    return None
                raise
            if ident.startswith("nzs1_"):
                state = read_native_state_file(tmp, ident)
                if state.derivation is not None:
                    from natlang_neuralese.model.native_state_derivation import verify_state_derivation
                    verify_state_derivation(self, state.load())
            else:
                self._verify_tensor(tmp, ident)
            target.parent.mkdir(parents=True, exist_ok=True)
            os.chmod(tmp, 0o444)
            os.replace(tmp, target)
        return target

    def native_state_file(self, block_id):
        if not isinstance(block_id, str) or not ARTIFACT.fullmatch(block_id):
            return None
        if not block_id.startswith("nzs1_"):
            raise ValueError("not a native state")
        with self._id_lock(block_id):
            path = self._fetch(block_id)
            if path is None:
                return None
            stat = path.stat()
            with self._index_lock:
                state = self._files.get(block_id)
                if state is not None and state.file_key == (stat.st_dev, stat.st_ino, stat.st_size):
                    self._files.move_to_end(block_id)
                    return state
            state = read_native_state_file(path, block_id)
            with self._index_lock:
                self._files[block_id] = state
                self._files.move_to_end(block_id)
                while len(self._files) > self._FILES_KEPT:
                    self._files.popitem(last=False)
            return state

    def get_native_state(self, block_id):
        state = self.native_state_file(block_id)
        return NativeStateRecord(state.id, state.load()) if state is not None else None

    def get_native_tensor_artifact(self, artifact_id):
        if not isinstance(artifact_id, str) or not ARTIFACT.fullmatch(artifact_id):
            return None
        if not artifact_id.startswith("nnt1_"):
            raise ValueError("not a native tensor artifact")
        with self._id_lock(artifact_id):
            path = self._fetch(artifact_id)
            if path is None:
                return None
            artifact, actual = decode_native_tensor_artifact(path.read_bytes())
            if actual != artifact_id:
                raise ValueError("native tensor content ID mismatch")
            return NativeTensorRecord(actual, artifact)

    def adopt_native_state_file(self, path, owner=None, *, expected_id=None, metadata=None, token_ids=None):
        path = Path(path)
        state = read_native_state_file(path, expected_id)
        if metadata is not None and state.metadata() != json.loads(json.dumps(metadata)):
            raise ValueError("native state metadata differs from requested state")
        if token_ids is not None and state.token_ids.tolist() != [int(t) for t in token_ids]:
            raise ValueError("captured producer token IDs differ")
        if state.derivation is not None:
            from natlang_neuralese.model.native_state_derivation import verify_state_derivation
            verify_state_derivation(self, state.load())
        with self._id_lock(state.id):
            target = self._install(state.id, path)
            if path != target:
                path.unlink(missing_ok=True)
            stored = self.native_state_file(state.id)
        if owner is not None:
            self.hold(owner, [state.id])
        return stored

    def _put_verified_native_state(self, record, owner):
        with self._scratch() as path:
            write_native_state_file(path, record.block.metadata(), record.block.tensors())
            with self._id_lock(record.id):
                self._install(record.id, path)
        if owner is not None:
            self.hold(owner, [record.id])
        return record

    def _put_verified_native_tensor(self, record, owner):
        with self._scratch() as path:
            path.write_bytes(encode_native_tensor_artifact(record.artifact))
            with self._id_lock(record.id):
                self._install(record.id, path)
        if owner is not None:
            self.hold(owner, [record.id])
        return record

    def _publish_staged_record(self, source, record, owner):
        with self._id_lock(record.id):
            self._install(record.id, source)
        if owner is not None:
            self.hold(owner, [record.id])

    def contains(self, block_id):
        if not isinstance(block_id, str) or not ARTIFACT.fullmatch(block_id):
            return False
        key = self._key(block_id)
        if self._path(block_id).is_file():
            return True
        try:
            self.s3.head_object(Bucket=self.bucket, Key=key)
            return True
        except ClientError as error:
            if code(error) in MISSING:
                return False
            raise

    def _owner_key(self, owner):
        return self.prefix + "/owners/" + hashlib.sha256(owner.encode()).hexdigest() + ".json"

    def _owner_read(self, owner):
        key = self._owner_key(owner)
        try:
            obj = self.s3.get_object(Bucket=self.bucket, Key=key)
        except ClientError as error:
            if code(error) in MISSING:
                return {"owner": owner, "holds": [], "pins": {}}, None
            raise
        body = obj["Body"]
        try:
            value = json.loads(body.read())
        finally:
            body.close()
        if value["owner"] != owner:
            raise ValueError("owner metadata collision")
        return value, obj["ETag"]

    def _owner_update(self, owner, mutate):
        # CAS serializes only competing changes to the SAME owner. No central
        # database or global coordination is needed for independent sessions.
        key = self._owner_key(owner)
        for attempt in range(12):
            value, etag = self._owner_read(owner)
            if not mutate(value):
                return
            body = json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
            condition = {"IfMatch": etag} if etag else {"IfNoneMatch": "*"}
            try:
                self.s3.put_object(Bucket=self.bucket, Key=key, Body=body,
                                   ContentType="application/json", **condition)
                return
            except ClientError as error:
                if code(error) not in CONFLICT:
                    raise
                time.sleep(random.uniform(0.5, 1.0) * min(.01 * 2 ** attempt, .25))
        raise RuntimeError("owner metadata contention; retry request")

    def _existing_ids(self, block_ids):
        ids = sorted({ident for ident in block_ids if isinstance(ident, str) and ARTIFACT.fullmatch(ident)})
        if not ids:
            return set()
        if len(ids) == 1:
            return {ids[0]} if self.contains(ids[0]) else set()
        return {ident for ident, present in zip(ids, self._io.map(self.contains, ids)) if present}

    def hold(self, owner, block_ids):
        existing = self._existing_ids(block_ids)
        if not existing:
            return
        def mutate(value):
            new = sorted(set(value["holds"]) | existing)
            if new == value["holds"]:
                return False
            value["holds"] = new
            return True
        self._owner_update(owner, mutate)

    def pin(self, block_id, owner=None):
        if not self.contains(block_id):
            raise KeyError(block_id)
        def mutate(value):
            pins = value["pins"]
            pins[block_id] = pins.get(block_id, 0) + 1
            if owner is not None:
                value["holds"] = sorted(set(value["holds"]) | {block_id})
            return True
        self._owner_update(owner or "", mutate)

    def unpin(self, block_id, owner=None):
        def mutate(value):
            pins = value["pins"]
            if block_id not in pins:
                return False
            pins[block_id] -= 1
            if not pins[block_id]:
                del pins[block_id]
            return True
        self._owner_update(owner or "", mutate)

    def collect(self, referenced, owner=None):
        # Release holds atomically. Physical GC must be a separate coordinated
        # mark/sweep with an admission barrier; never delete from live workers.
        if owner is not None:
            existing = self._existing_ids(referenced)
            def mutate(value):
                new = sorted(existing | set(value["pins"]))
                if new == value["holds"]:
                    return False
                value["holds"] = new
                return True
            self._owner_update(owner, mutate)
        return []

    def holders(self, block_id):
        owners = set()
        paginator = self.s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=self.prefix + "/owners/"):
            for obj in page.get("Contents", []):
                try:
                    body = self.s3.get_object(Bucket=self.bucket, Key=obj["Key"])["Body"]
                except ClientError as error:
                    if code(error) in MISSING:
                        continue
                    raise
                try:
                    value = json.loads(body.read())
                finally:
                    body.close()
                if block_id in value["holds"]:
                    owners.add(value["owner"])
        return owners

    @property
    def resident(self):
        return 0  # tensor payloads are not retained in Python memory

    def close(self):
        self._io.shutdown(wait=True)

    def __len__(self):
        # Local cache inventory, not a bucket-wide list on the hot path.
        return sum(1 for _ in (self.directory / "blocks").glob("*/*.safetensors"))
