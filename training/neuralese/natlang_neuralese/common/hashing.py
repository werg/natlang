"""SHA-256 helpers whose output feeds immutable corpus manifests.

Digests are lowercase hex. Changing any behaviour here changes provenance
hashes, so the golden digests in tests/test_common_hashing_jsonio.py pin it.
"""
from __future__ import annotations

import hashlib
import os
import threading
from typing import Any

from .jsonio import canonical_json_bytes

FILE_CHUNK_BYTES = 1024 * 1024
_CACHE_INDEX_LOCK = threading.RLock()
_CACHE_INDEX = {'path': None, 'signature': None, 'position': 0, 'entries': {}}


def sha256_hex(data: bytes) -> str:
    """Hex SHA-256 of the given bytes."""
    return hashlib.sha256(data).hexdigest()


def sha256_file_hex(path: str | os.PathLike[str], chunk_size: int = FILE_CHUNK_BYTES, *, drop_cache: bool = False) -> str:
    """Hex SHA-256 of a file's bytes, read in bounded chunks (chunk size never changes the digest).

    ``drop_cache``: drop the file's cached pages first, so the hash reads what reached the disk.
    """
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        if drop_cache and hasattr(os, "posix_fadvise"):
            os.posix_fadvise(stream.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
        for chunk in iter(lambda: stream.read(chunk_size), b""):
            digest.update(chunk)
    return digest.hexdigest()


def canonical_json_sha256_hex(value: Any, *, allow_nan: bool = True) -> str:
    """Hex SHA-256 of `canonical_json_bytes(value)`."""
    return sha256_hex(canonical_json_bytes(value, allow_nan=allow_nan))


def sha256_reference(value: Any) -> str | None:
    """Return a digest from a bound reference or a bare 64-character digest."""
    if isinstance(value, dict):
        return value.get("sha256")
    if isinstance(value, str) and len(value) == 64:
        return value
    return None


def _hash_cache_path():
    from pathlib import Path
    return Path(os.environ.get("NATLANG_HASH_CACHE") or Path.home() / ".cache" / "natlang" / "sha256-cache.jsonl")


def _archive_receipt_digest(path, real: str, size: int) -> str | None:
    """The digest an archive receipt (``<path>.archived.json``, scripts/archive_to_external.py) recorded for the file a
    symlink now points to: the mover verified the copy against it."""
    import json
    from pathlib import Path
    records = []
    try:
        records.append(json.loads(Path(str(path) + ".archived.json").read_text()))
    except (OSError, ValueError):
        pass
    # A path given already resolved to the archive: the archive's manifest (archive root/manifest.jsonl) holds it.
    from .paths import resolve
    manifest = resolve("data_hdd", "natlang-development-data", "archive", "manifest.jsonl")
    if not records and real.startswith(str(manifest.parent) + os.sep):
        try:
            with open(manifest) as handle:
                for line in handle:
                    if real in line:
                        try:
                            records.append(json.loads(line))
                        except ValueError:
                            continue
        except OSError:
            pass
    for record in reversed(records):
        if os.path.realpath(record.get("dest", "")) == real and record.get("bytes") == size and record.get("sha256"):
            return record["sha256"]
    return None


def _cached_file_digest(cache, key):
    """Index the existing append log once, then consume only complete appends."""
    import json
    cache_path = os.path.abspath(cache)
    with _CACHE_INDEX_LOCK:
        try:
            with open(cache, 'rb') as handle:
                status = os.fstat(handle.fileno())
                signature = (status.st_dev, status.st_ino, status.st_size,
                             status.st_mtime_ns, status.st_ctime_ns)
                previous = _CACHE_INDEX['signature']
                reset = (_CACHE_INDEX['path'] != cache_path or previous is None
                         or previous[:2] != signature[:2]
                         or signature[2] < previous[2]
                         or (signature[2] == previous[2] and signature != previous))
                if reset:
                    _CACHE_INDEX.update(path=cache_path, signature=None, position=0, entries={})
                if _CACHE_INDEX['signature'] != signature:
                    handle.seek(_CACHE_INDEX['position'])
                    while True:
                        line = handle.readline()
                        if not line or not line.endswith(b'\n'):
                            break
                        _CACHE_INDEX['position'] = handle.tell()
                        try:
                            entry = json.loads(line)
                        except (ValueError, UnicodeError):
                            continue
                        if isinstance(entry, dict) and isinstance(entry.get('key'), str) and entry.get('sha256'):
                            _CACHE_INDEX['entries'].setdefault(entry['key'], entry['sha256'])
                    _CACHE_INDEX['signature'] = signature
                return _CACHE_INDEX['entries'].get(key)
        except OSError:
            _CACHE_INDEX.update(path=cache_path, signature=None, position=0, entries={})
            return None


def sha256_file_hex_cached(path: str | os.PathLike[str], *, trust_archive_receipt: bool = True) -> str:
    """Return a cached digest, with an opt-in content-verified cache identity.

    Existing callers retain the archive-receipt and legacy cache behavior. A
    caller that sets ``trust_archive_receipt=False`` gets a cache keyed by the
    exact device/inode/size/mtime/ctime tuple; cache misses hash the bytes through
    one descriptor and reject changes observed during the read. This mode catches
    same-size rewrites even when mtime is restored, without turning prior
    checkpoint cache entries into expensive cache misses.
    """
    import json
    real = os.path.realpath(path)
    status = os.stat(real)
    signature = (status.st_dev, status.st_ino, status.st_size,
                 status.st_mtime_ns, status.st_ctime_ns)
    key = (f"content|{real}|{status.st_dev}|{status.st_ino}|{status.st_size}|{status.st_mtime_ns}|{status.st_ctime_ns}"
           if not trust_archive_receipt else f"{real}|{status.st_size}|{status.st_mtime_ns}")
    cache = _hash_cache_path()
    cached = _cached_file_digest(cache, key)
    if cached is not None and not trust_archive_receipt:
        current = os.stat(real)
        if (current.st_dev, current.st_ino, current.st_size,
                current.st_mtime_ns, current.st_ctime_ns) != signature:
            raise RuntimeError(f"file changed while reusing cached digest: {real}")
        return cached
    if cached is not None:
        return cached
    digest = _archive_receipt_digest(path, real, status.st_size) if trust_archive_receipt else None
    if digest is None:
        hasher = hashlib.sha256()
        with open(real, "rb") as stream:
            before = os.fstat(stream.fileno())
            if (before.st_dev, before.st_ino, before.st_size,
                    before.st_mtime_ns, before.st_ctime_ns) != signature:
                raise RuntimeError(f"file changed before hashing: {real}")
            for chunk in iter(lambda: stream.read(FILE_CHUNK_BYTES), b""):
                hasher.update(chunk)
            after = os.fstat(stream.fileno())
        current = os.stat(real)
        if any((item.st_dev, item.st_ino, item.st_size, item.st_mtime_ns, item.st_ctime_ns) != signature
               for item in (after, current)):
            raise RuntimeError(f"file changed while hashing: {real}")
        digest = hasher.hexdigest()
    try:
        cache.parent.mkdir(parents=True, exist_ok=True)
        with open(cache, "a") as handle:
            handle.write(json.dumps({"key": key, "sha256": digest}) + "\n")
    except OSError:
        pass
    return digest


def _compact_path_kind(key: str):
    try:
        if key.startswith("content|"):
            path, *numbers = key[8:].rsplit("|", 5)
            if len(numbers) != 5:
                return None
            tuple(map(int, numbers))
            return path, 1
        path, size, mtime = key.rsplit("|", 2)
        int(size)
        int(mtime)
        return path, 0
    except (ValueError, AttributeError):
        return None


def _compact_build_index(source, connection, limit: int):
    import json
    import re
    scanned = discarded = offset = dropped = 0
    while offset < limit:
        raw = source.readline()
        offset += len(raw)
        if not raw:
            break
        scanned += 1
        if raw.endswith(b"\n"):
            try:
                row = json.loads(raw)
            except (ValueError, UnicodeError):
                row = {}
            if not isinstance(row, dict):
                row = {}
            key = row.get("key")
            digest = row.get("sha256")
            parsed = _compact_path_kind(key) if isinstance(key, str) else None
            if parsed and isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest):
                path, kind = parsed
                if path.startswith("/tmp/") or path.startswith("/var/tmp/"):
                    discarded += 1
                else:
                    # Keep the first digest for each exact key, including when
                    # signatures recur. Keep only the last observed signature
                    # per source pathname/kind in the compacted lookup log.
                    connection.execute("INSERT OR IGNORE INTO digests VALUES (?,?)", (key, digest))
                    connection.execute(
                        "INSERT INTO latest VALUES (?,?,?) ON CONFLICT(path,kind) DO UPDATE SET cache_key=excluded.cache_key",
                        (path, kind, key),
                    )
        if offset - dropped >= 8 * 1024**2 and hasattr(os, "posix_fadvise"):
            os.posix_fadvise(source.fileno(), dropped, offset - dropped, os.POSIX_FADV_DONTNEED)
            dropped = offset
    return scanned, discarded


def _compact_hash_cache_file(path):
    import json
    import sqlite3
    import stat
    import tempfile
    import time
    from pathlib import Path

    before = path.lstat()
    if not stat.S_ISREG(before.st_mode):
        raise ValueError("hash cache must be a regular file")
    temporary = index = None
    connection = None
    try:
        descriptor, name = tempfile.mkstemp(prefix=".compact-index-", dir=path.parent)
        os.close(descriptor)
        index = Path(name)
        connection = sqlite3.connect(index)
        for sql in (
            "PRAGMA journal_mode=OFF",
            "PRAGMA synchronous=OFF",
            "PRAGMA cache_size=-8192",
            "PRAGMA temp_store=FILE",
        ):
            connection.execute(sql)
        connection.execute("CREATE TABLE digests (cache_key TEXT PRIMARY KEY, digest TEXT)")
        connection.execute("CREATE TABLE latest (path TEXT,kind INTEGER,cache_key TEXT,PRIMARY KEY(path,kind))")
        with path.open("rb") as source:
            scanned, discarded = _compact_build_index(source, connection, before.st_size)
        connection.commit()
        kept = 0
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as target:
            temporary = Path(target.name)
            for key, digest in connection.execute(
                "SELECT latest.cache_key,digest FROM latest JOIN digests USING(cache_key)"
            ):
                target.write((json.dumps({"key": key, "sha256": digest}) + "\n").encode())
                kept += 1
            target.flush()
            os.fsync(target.fileno())
            os.chmod(temporary, stat.S_IMODE(before.st_mode))
        latest = path.lstat()
        if (latest.st_dev, latest.st_ino) != (before.st_dev, before.st_ino):
            raise ValueError("hash cache was replaced while compacting")
        # Cache writers need not cooperate: an append missed at this boundary
        # causes a cache miss and a fresh source hash, never unverified reuse.
        os.replace(temporary, path)
        temporary = None
        after = path.stat()
        state = {"device": after.st_dev, "inode": after.st_ino, "bytes": after.st_size, "unix": time.time()}
        state_path = path.with_name(path.name + ".compact-state.json")
        state_path.write_text(json.dumps(state) + "\n")
        fd = os.open(path.parent, os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        return {
            "compacted": True,
            "before_bytes": before.st_size,
            "after_bytes": after.st_size,
            "scanned_entries": scanned,
            "retained_entries": kept,
            "discarded_disposable_entries": discarded,
            "observed_concurrent_append_bytes": max(0, latest.st_size - before.st_size),
            "scope": (
                "derived digest cache only; retain first digest for each surviving exact key "
                "and last observed signature per path/kind; source signatures are checked on "
                "lookup; misses rehash source bytes"
            ),
        }
    finally:
        if connection is not None:
            connection.close()
        for item in (temporary, index):
            if item is not None:
                item.unlink(missing_ok=True)


def compact_hash_cache(path: str | os.PathLike[str] | None = None, *, threshold: int = 128 * 1024**2) -> dict:
    """Bound digest-cache history without walking source files or changing their bytes."""
    import fcntl
    import json
    import time
    from pathlib import Path

    target = _hash_cache_path() if path is None else Path(path)
    if not target.exists() or target.stat().st_size < threshold:
        return {"compacted": False}
    with target.with_name(target.name + ".compact.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"compacted": False, "reason": "another compactor is active"}
        if threshold > 0:
            try:
                prior = json.loads(target.with_name(target.name + ".compact-state.json").read_text())
                current = target.stat()
                if (
                    (current.st_dev, current.st_ino) == (prior["device"], prior["inode"])
                    and current.st_size - prior["bytes"] < 64 * 1024**2
                    and time.time() - prior["unix"] < 86400
                ):
                    return {"compacted": False, "reason": "recently compacted; little new cache history"}
            except (OSError, ValueError, KeyError, TypeError):
                pass
        return _compact_hash_cache_file(target)


def main(argv: list[str] | None = None) -> int:
    import argparse
    import json
    from pathlib import Path

    parser = argparse.ArgumentParser(description="SHA-256 hash cache utilities.")
    sub = parser.add_subparsers(dest="command", required=True)
    comp = sub.add_parser("compact", help="Compact the derived sha256-cache.jsonl log in place.")
    comp.add_argument("--path", type=Path, default=_hash_cache_path())
    comp.add_argument("--threshold-mib", type=int, default=128)
    comp.add_argument("--receipt", type=Path)
    args = parser.parse_args(argv)
    if args.command == "compact":
        result = compact_hash_cache(args.path, threshold=args.threshold_mib * 1024**2)
        if args.receipt:
            args.receipt.write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
