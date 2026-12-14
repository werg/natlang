"""Create a coherent SQLite snapshot while an authoring database remains live."""
import argparse
from contextlib import closing
import os
import sqlite3
import tempfile
from pathlib import Path
from artifacts import digest

def snapshot(source, destination):
    source, destination = Path(source).resolve(strict=True), Path(destination).resolve()
    if source == destination or destination.exists():
        raise ValueError("use a new snapshot path; never replace the authoring DB or an existing release")
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, scratch = tempfile.mkstemp(prefix=".kb-snapshot-", dir=destination.parent)
    os.close(fd)
    try:
        # SQLite's backup API includes committed WAL data and all index tables.
        with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as reader:
            with closing(sqlite3.connect(scratch)) as writer:
                reader.backup(writer, pages=4096, sleep=.05)
                writer.execute("PRAGMA journal_mode=DELETE")
                if writer.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                    raise ValueError("SQLite snapshot integrity check failed")
        with open(scratch, "rb") as stream:
            os.fsync(stream.fileno())
        os.link(scratch, destination)  # refuses replacement if another publisher won
        return digest(destination)
    finally:
        Path(scratch).unlink(missing_ok=True)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("destination", type=Path)
    a = p.parse_args()
    print(snapshot(a.source, a.destination), a.destination)

if __name__ == "__main__":
    main()
