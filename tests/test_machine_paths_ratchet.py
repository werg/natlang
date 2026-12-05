import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import check_machine_paths as c  # noqa: E402


def test_no_new_machine_paths():
    new, _gone = c.compare(c.offenders(), c.load_baseline())
    assert not new, f"new files with absolute machine paths (use common.paths): {new}"


def test_compare_detects_new_and_removed():
    assert c.compare(["a", "b"], ["b", "c"]) == (["a"], ["c"])


def test_scan_includes_new_sources_before_staging_but_excludes_ignored_files(tmp_path):
    import subprocess

    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / ".gitignore").write_text("ignored.py\n")
    (tmp_path / "tracked.py").write_text("portable = True\n")
    subprocess.run(["git", "add", "tracked.py"], cwd=tmp_path, check=True)
    # A newline in a legal filename also verifies NUL-delimited Git output.
    source = "new source\nwith newline.py"
    (tmp_path / source).write_text('legacy_path = "/home/werg/local-data"\n')
    (tmp_path / "ignored.py").write_text('legacy_path = "/mnt/external/private"\n')
    assert c.offenders(tmp_path) == [source]
    subprocess.run(["git", "add", source], cwd=tmp_path, check=True)
    assert c.offenders(tmp_path) == [source]
