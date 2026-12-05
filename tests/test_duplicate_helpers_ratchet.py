import sys
import subprocess
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import check_duplicate_helpers as c  # noqa: E402


def test_duplicate_helpers_only_fall():
    grown, _shrunk = c.compare(c.counts(), c.load_baseline())
    assert not grown, f"duplicate helper definitions grew: {grown}"


def test_compare_semantics():
    assert c.compare({"a": 2, "n": 1}, {"a": 1, "b": 3}) == (["a: 1 -> 2", "n: 0 -> 1"], ["b: 3 -> 0"])


def test_counts_include_new_source_before_staging_but_not_ignored_files(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "tracked.py").write_text("def sha(value): return value\n")
    subprocess.run(["git", "-C", str(tmp_path), "add", "tracked.py"], check=True)
    (tmp_path / "new.py").write_text("def canonical(value): return value\n")
    (tmp_path / ".gitignore").write_text("ignored.py\n")
    (tmp_path / "ignored.py").write_text("def write_json(value): return value\n")
    assert c.counts(tmp_path) == {"new.py": 1, "tracked.py": 1}
