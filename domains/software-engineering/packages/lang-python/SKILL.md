# Python Software Maintenance Playbook

1. Reproduce the failing behavior first with a targeted `pytest -q <test_path>::<test_name>` or `python3 -m unittest` command before editing any source file.
2. Check for virtual environments or editable installs (`python3 -c "import <pkg>; print(<pkg>.__file__)"`) so you edit the code actually being imported.
3. Keep patches minimal and typed; add or update a focused regression test covering the reported edge case.
4. Re-run the targeted failing test first, then the surrounding module test suite to verify existing behavior was preserved.
5. Syntax checks (`py_compile`) do not catch runtime `NameError`s or missing executables: run generated scripts end-to-end, verify external binaries with `shutil.which` (providing a `/proc` fallback when `ps` is absent in minimal containers), and inspect exact `subprocess.run(..., check=False)` exit codes (e.g. `grep` status 1 means no matches, not an error).
