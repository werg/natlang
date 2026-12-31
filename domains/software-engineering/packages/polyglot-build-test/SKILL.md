# Polyglot Build & Test Playbook

Use `polyglotBuildTest` in `eval` to detect the repo's toolchain, compile, run tests, verify contracts, and compact error logs in one turn instead of probing commands manually:

```ts
const files = await ls();
const pkgText = files.includes('package.json') ? String(await read('package.json')) : undefined;
const res = await polyglotBuildTest.runPolyglotBuildTest(sh, files, { packageJsonText: pkgText });
const digest = res.ok ? res.boundedOutput : polyglotBuildTest.summarizeDiagnostics(res.boundedOutput).compactText;
```

1. **One-shot detection & execution:** `polyglotBuildTest.runPolyglotBuildTest(sh, files, { packageJsonText })` automatically picks Node/TS (`vitest`, `jest`, `mocha`, `node --test`, `tsc --noEmit`), C++17 (`cmake` + `ctest`, `make`, or `g++ -std=c++17`), Rust (`cargo test`), Go (`go test ./...`), or Python (`pytest -q`).
2. **Pre-submit contract suites when no local test harness exists:**
   - Python: `polyglotBuildTest.runPythonContractCheck(sh, file, snippet)` (checks `py_compile`, imports from workspace root, and verifies exact return types, edge/empty inputs, formatting, and required exceptions in ONE call).
   - Node ESM: `polyglotBuildTest.runNodeEsmContractCheck(sh, file, snippet)` (runs `node --check` + workspace-relative ESM import in ONE call — never write scratch ESM scripts into `/tmp` where `./module.js` breaks). When testing JS against `INSTRUCTIONS.md`/starter skeletons, verify return container shape (e.g., `string[]` lines vs single string) and normalize `-0` to `0` (`val === 0 ? 0 : val`) since Jest `toEqual` uses `Object.is`.
   - C++17: `polyglotBuildTest.compileAndRunCppSmoke(sh, sources, { driverCode })` (compiles, runs, and cleans up `.scratch/` in ONE command — include a `const` object test in `driverCode` to verify `const`-qualified getters and exact `snake_case`/namespace class names).
3. **Never assume `/tmp` persists across separate shell calls:** In containerized sandboxes, `/tmp` may be wiped between commands and is blocked from `eval`'s `read(...)`. Always chain scratch build+run in a single command or use the self-cleaning helpers above, then confirm clean workspace state with `polyglotBuildTest.checkWorkspaceCleanliness(sh)`.
4. **Compact diagnostics before iterating:** Inspect `res.firstErrors` and `polyglotBuildTest.summarizeDiagnostics(output)` (or `await compressOutput(output, 'root cause', { representation: 'text' })`) instead of re-reading huge compiler/traceback dumps across many turns.
