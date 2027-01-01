# Python Engineering & Scientific Stack Playbook

Compose the mounted `.nl` procedures (`reproducePytest.nl`, `designPythonPatch.nl`, `auditPythonLibraryContract.nl`, `debugPythonPackagingAndImports.nl`) with crisp repo path normalization (`repoPath`).

## First-Principles Python Engineering

1. **Contract & Environment Inspection First:**
   - Check `python3 --version`, installed packages, `pyproject.toml`/`setup.py`/`pytest.ini`, starter file signatures, and exact test files before coding.
   - Match function/class names, parameter names (including keyword-only `*` and positional-only `/` args!), default values, exact return types (`tuple` vs `list`, `dict` vs `OrderedDict`, `pd.DataFrame` vs `np.ndarray`, `matplotlib.axes.Axes` vs `Figure`), and exact exception classes (`ValueError`, `TypeError`, `KeyError`, `FileNotFoundError`).

2. **Stdlib & Scientific Stack Traps (`auditPythonLibraryContract.nl`):**
   - **Headless plotting (`matplotlib`/`seaborn`):** Always ensure non-interactive backend (`matplotlib.use('Agg')` or `MPLBACKEND=Agg`) before importing `pyplot`; return the exact requested object (`Axes` vs `Figure`) and close figures only when the caller does not inspect them!
   - **`pandas` & `numpy`:** Guard against chained-assignment `SettingWithCopyWarning`, `NaN` equality (`pd.isna` instead of `== np.nan`), integer vs float dtype coercion, index alignment (`reset_index(drop=True)` when needed), `ddof=0` vs `ddof=1` in `std`/`var`, empty DataFrame/Series edge cases, and deprecated APIs (`df.append` removed in pandas 2.x -> use `pd.concat`; `np.float`/`np.int` removed -> use `float`/`int`).
   - **Exactness & Randomness:** Use `fractions.Fraction` or `decimal.Decimal` when exact decimal/rational arithmetic is required; respect explicit `random.Random(seed)` or `np.random.default_rng(seed)` without mutating global RNG state unless the spec explicitly asks for global `random.seed`/`np.random.seed`.
   - **Files, Encodings & Subprocesses:** Always specify `encoding='utf-8'` on text I/O, use `with open(...)` context managers, avoid `shell=True` unless shell syntax is required, and pass `newline=''` when writing CSV files.
   - **Mutability & Closures:** Never use mutable default arguments (`def f(x=[])`); never mutate caller-passed lists/dicts/DataFrames in place unless specified; beware loop-variable late binding in lambdas (`lambda i=i: ...`).

3. **Packaging, Imports & Verification (`reproducePytest.nl`, `debugPythonPackagingAndImports.nl`):**
   - Run `pytest -q` (or `python3 -m unittest`) targeting the failing test first, then the full suite after your final edit.
   - If imports fail, inspect `sys.path`, `src/` layout, `__init__.py`, and editable installs (`PYTHONPATH=src pytest`) rather than hacking `sys.path` inside library modules.
   - When no test file exists, write a short verification script checking normal inputs, empty/zero/NaN/negative inputs, return types, immutability, and error contracts — and remove temporary scripts before returning.
