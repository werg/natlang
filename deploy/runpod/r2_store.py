"""Local TensorStore plus immutable R2 backing. Remote ownership/GC is deliberately not implemented."""
import os
import tempfile
from pathlib import Path
from botocore.exceptions import ClientError
from natlang_neuralese.serve.store import TensorStore, read_native_state_file, NativeTensorRecord
from natlang_neuralese.model.native_artifact import decode_native_tensor_artifact
from artifacts import ARTIFACT, artifact_key, client, digest, download

class R2Store(TensorStore):
    def __init__(self, directory, *, s3=None, bucket=None, prefix=None):
        super().__init__(directory)
        self.s3 = s3 if s3 is not None else client()
        self.bucket = bucket or os.environ["NATLANG_R2_BUCKET"]
        self.prefix = prefix or os.environ["NATLANG_R2_STATE_PREFIX"]
        if not self.prefix.strip("/"):
            raise ValueError("a dedicated private state prefix is required")

    def _key(self, ident):
        return artifact_key(self.prefix, ident)

    def _known(self, ident):
        # Called with the local store lock held. Each replica has a separate SQLite store.
        if super()._known(ident):
            return True
        if not isinstance(ident, str) or not ARTIFACT.fullmatch(ident):
            return False
        target = self._path(ident)
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".hydrate-")
        os.close(fd)
        try:
            try:
                download(self.s3, self.bucket, self._key(ident), tmp)
            except ClientError as error:
                if error.response["Error"]["Code"] in ("NoSuchKey", "404", "NotFound"):
                    return False
                raise
            if ident.startswith("nzs1_"):
                size = read_native_state_file(tmp, ident).nbytes
            else:
                artifact, actual = decode_native_tensor_artifact(Path(tmp).read_bytes())
                if actual != ident:
                    raise ValueError("remote artifact content ID mismatch")
                size = self._size(NativeTensorRecord(actual, artifact))
            os.replace(tmp, target)
            self._db.execute("INSERT INTO blocks (id, bytes) VALUES (?, ?)", (ident, size))
            return True
        finally:
            Path(tmp).unlink(missing_ok=True)

    def _publish(self, ident):
        # Only previously validated immutable files are published. Never overwrite another writer.
        path = self._path(ident)
        sha = digest(path)
        key = self._key(ident)
        with path.open("rb") as stream:
            try:
                self.s3.put_object(Bucket=self.bucket, Key=key, Body=stream,
                                   ContentLength=path.stat().st_size,
                                   Metadata={"sha256": sha}, IfNoneMatch="*")
            except ClientError as error:
                if error.response["Error"]["Code"] not in ("PreconditionFailed", "412"):
                    raise
                head = self.s3.head_object(Bucket=self.bucket, Key=key)
                if head.get("Metadata", {}).get("sha256") != sha or head["ContentLength"] != path.stat().st_size:
                    raise ValueError("remote artifact collision") from error

    def _write(self, record):
        super()._write(record)
        self._publish(record.id)

    def _put_verified_native_state(self, record, owner):
        result = super()._put_verified_native_state(record, owner)
        with self._lock:
            self._publish(result.id)
        return result

    def _put_verified_native_tensor(self, record, owner):
        result = super()._put_verified_native_tensor(record, owner)
        with self._lock:
            self._publish(result.id)
        return result

    def adopt_native_state_file(self, *args, **kwargs):
        result = super().adopt_native_state_file(*args, **kwargs)
        with self._lock:
            self._publish(result.id)
        return result

    def _put_native_archive_bounded(self, payloads, owner):
        ids = super()._put_native_archive_bounded(payloads, owner)
        with self._lock:
            for ident in ids:
                self._publish(ident)
        return ids

    def hold(self, owner, block_ids):
        ids = set(block_ids)
        with self._lock:
            for ident in ids:
                self._known(ident)
        return super().hold(owner, ids)
