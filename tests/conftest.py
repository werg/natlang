import os
from pathlib import Path

import pytest

# Runtime inventories, task collectors and exact source bindings in tests must
# describe the checkout under test. The logical ``repo`` root otherwise falls
# back to the DGX machine default, which does not exist on CI runners and is a
# different revision in a linked worktree. scripts/check-main.sh exports the
# same value; a plain ``python -m pytest`` run (the GitHub workflow) now gets it
# too. Tests of the default resolution remove it with monkeypatch.
os.environ["NATLANG_REPO"] = str(Path(__file__).resolve().parents[1])
# Pytest's configured pythonpath updates only this interpreter's sys.path.
# Actual owner/launcher tests spawn Python children, which must import the same
# checkout even in a linked worktree without an editable package installation.
_test_root = Path(__file__).resolve().parents[1]
os.environ["PYTHONPATH"] = os.pathsep.join(dict.fromkeys([
    str(_test_root / "training" / "neuralese"), str(_test_root),
    *filter(None, os.environ.get("PYTHONPATH", "").split(os.pathsep)),
]))

# Native execution is batch invariant: a row's arithmetic must not depend on how
# many other rows share its GEMM (graph vs cached execution, chunked guidance
# replay, single- vs multi-token decode). CUDA uses the invariant kernels in
# natlang_neuralese.maple.fused_moe. On x86 CPU PyTorch's FP32 GEMM is MKL,
# whose default kernels take different code paths for different row counts
# (an M=1 product differs from the same row inside an M=5 product). MKL's strict
# conditional-numerical-reproducibility mode makes each output element's
# reduction independent of the matrix partitioning. MKL reads this setting at
# its first BLAS call, so it is set before any test imports torch, and child
# processes inherit it. It has no effect on non-MKL builds (aarch64/DGX).
os.environ.setdefault("MKL_CBWR", "AUTO,STRICT")
# Producers and consumers record into the training-data registry (natlang_neuralese.common.data_registry). Tests write
# to a disposable journal, never the machine's, and their fixture data is not registered: consumers read it unregistered
# (recorded). Tests of the registry itself remove the opt-out with monkeypatch.
import tempfile  # noqa: E402
os.environ["NATLANG_DATA_REGISTRY"] = tempfile.mkdtemp(prefix="natlang-data-registry-test-")
os.environ["NATLANG_ALLOW_UNREGISTERED_DATA"] = "1"


@pytest.fixture
def protected_worlds_available():
    """Skip a test that reads the real ProtectedWorlds registry where its sources are not on this machine (the held
    data lives on the DGX); custody itself still fails closed."""
    from natlang_neuralese.common.custody import CustodyError, ProtectedWorlds
    try:
        ProtectedWorlds.load()
    except CustodyError as error:
        pytest.skip(f'protected-worlds sources are not available: {error}')


# Research dependencies that no extra in pyproject.toml installs: hindsight-kb (its own repository, found by
# natlang_neuralese.compiler.hkb_dependency) and the Tinker SDK. Where one is absent (a fresh clone, CI), a test module
# that imports it is reported as skipped with the reason; any other missing module is still a collection error.
OPTIONAL_MODULES = {
    'hindsight_kb': 'hindsight-kb (set NATLANG_HINDSIGHT_KB to its checkout)',
    'tinker': 'the Tinker SDK',
    'tml_renderers': "the Tinker SDK's renderers",
}


def _optional_module_reason(missing):
    if not isinstance(missing, ModuleNotFoundError) or not missing.name:
        return None
    top = missing.name.split('.', 1)[0]
    return OPTIONAL_MODULES.get(top)


class _OptionalDependencyModule(pytest.Module):
    def _getobj(self):
        try:
            return super()._getobj()
        except self.CollectError as error:
            reason = _optional_module_reason(error.__cause__)
            if reason:
                pytest.skip(f'{self.path.name} needs {reason}', allow_module_level=True)
            raise


def pytest_pycollect_makemodule(module_path, parent):
    return _OptionalDependencyModule.from_parent(parent, path=module_path)


def _missing_on_this_machine(error):
    """Why a test that raised ``error`` cannot run here, or None. Only two causes count: an undeclared optional
    module above, and a registered held-eval manifest that this machine does not have (they live on the training host)."""
    seen = set()
    while error is not None and id(error) not in seen:
        seen.add(id(error))
        reason = _optional_module_reason(error)
        if reason:
            return f'needs {reason}'
        if isinstance(error, FileNotFoundError) and error.filename:
            try:
                from natlang_neuralese.rl import held_eval
                manifest_paths = {str(path) for _, path in held_eval.held_manifests()}
            except Exception:
                manifest_paths = set()
            if str(error.filename) in manifest_paths:
                return 'the registered held-eval manifests are not on this machine'
        error = error.__cause__ or error.__context__
    return None


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_call(item):
    outcome = yield
    if outcome.excinfo is None:
        return
    reason = _missing_on_this_machine(outcome.excinfo[1])
    if reason:
        outcome.force_exception(pytest.skip.Exception(reason, _use_item_location=True))
