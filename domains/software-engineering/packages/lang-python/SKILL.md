# Python Software Maintenance Playbook

Compose `reproducePytest.nl` and `designPythonPatch.nl` with `repoPath.ts` (`repoRelativePath`, `sortedRepoRelativePaths`) and `polyglotBuildTest.runPythonContractCheck`:

1. **Normalize paths first:** Always work with workspace-relative paths (`repoPath.repoRelativePath`); never write scratch scripts outside the workspace root.
2. **Reproduce narrowly, verify broadly:** Run `reproducePytest.nl` to target the single failing test node with `pytest -q --tb=short`, then run the full relevant test file/suite after patching.
3. **Design clean Python patches (`designPythonPatch.nl`):** Check standard-library-first solutions (`fractions`, `decimal`, `pathlib`, `itertools`, `collections`, `json`, `csv`, `sqlite3`) rather than assuming optional third-party libraries are installed. Preserve caller inputs, exact return types, and required exceptions.
4. **Verify untested deliverables:** When no test harness exists, verify syntax (`py_compile`), module import from the workspace root, and edge cases in one call via `polyglotBuildTest.runPythonContractCheck`.
