import builtins
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training/neuralese"))


import pytest  # noqa: E402
from natlang_neuralese.common import paths # noqa: E402


@pytest.fixture(autouse=True)
def clean(monkeypatch, tmp_path):
    for name in paths.DEFAULTS:
        monkeypatch.delenv(f"NATLANG_{name.upper()}", raising=False)
    monkeypatch.setenv(paths.PROFILE_ENV, str(tmp_path / "machine.toml"))


def test_defaults_follow_the_checkout_and_user_data_directory():
    repo = Path(paths.__file__).resolve().parents[4]
    data = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))).expanduser() / "natlang"
    assert paths.root("repo") == repo
    assert paths.root("models") == data / "models"
    assert paths.root("data_nvme") == data / "data"
    assert paths.root("data_hdd") == data / "bulk"
    assert paths.root("archive") == data / "archive"
    assert paths.resolve("llama_cpp", "gguf-py") == repo / "vendor" / "llama.cpp" / "gguf-py"
    assert paths.root("hindsight_kb") == repo.parent / "hindsight-kb"


def test_profile_overrides_default(tmp_path):
    (tmp_path / "machine.toml").write_text('models = "/x/models"\n')
    assert str(paths.root("models")) == "/x/models"
    (tmp_path / "machine.toml").write_text('[roots]\narchive = "/a"\n')
    assert str(paths.root("archive")) == "/a"


def test_env_beats_profile(tmp_path, monkeypatch):
    (tmp_path / "machine.toml").write_text('models = "/x/models"\n')
    monkeypatch.setenv("NATLANG_MODELS", "/env/models")
    assert str(paths.root("models")) == "/env/models"


def test_bad_profile_ignored(tmp_path):
    (tmp_path / "machine.toml").write_text("not = [toml")
    assert str(paths.root("models")) == paths.DEFAULTS["models"]


def test_unknown_root():
    with pytest.raises(KeyError):
        paths.root("nope")


def test_local_hardware_policy_does_not_change_root_resolution(tmp_path):
    (tmp_path / "machine.toml").write_text('[roots]\nmodels = "/local/model-store"\n[memory]\nunified_memory = true\n')
    assert paths.root("models") == Path("/local/model-store")
    assert paths.machine_profile(strict=True)["memory"] == {"unified_memory": True}


def test_strict_profile_reader_fails_on_broken_safety_configuration(tmp_path):
    assert paths.machine_profile(strict=True) == {}
    (tmp_path / "machine.toml").write_text("not = [toml")
    with pytest.raises(ValueError, match="cannot read machine configuration"):
        paths.machine_profile(strict=True)


@pytest.mark.parametrize("configured", [False, True])
def test_toml_dependency_is_required_only_for_an_existing_profile(tmp_path, monkeypatch, configured):
    if configured:
        (tmp_path / "machine.toml").write_text('[memory]\nunified_memory = true\n')
    original_import = builtins.__import__

    def without_toml(name, *args, **kwargs):
        if name in {"tomllib", "tomli"}:
            raise ModuleNotFoundError(name)
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", without_toml)
    if configured:
        with pytest.raises(ValueError, match="install tomli for Python 3.10"):
            paths.machine_profile(strict=True)
    else:
        assert paths.machine_profile(strict=True) == {}
        assert paths.root("models") == Path(paths.DEFAULTS["models"])
