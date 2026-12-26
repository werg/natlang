# Polyglot Build & Test Playbook

Use `polyglotBuildTest` in `eval` to detect the repo's toolchain, compile, run tests, and parse structured pass/fail results in one turn instead of probing commands manually:

```ts
const files = await ls();
const pkgText = files.includes('package.json') ? String(await read('package.json')) : undefined;
const res = await polyglotBuildTest.runPolyglotBuildTest(sh, files, { packageJsonText: pkgText });
// For long compiler/test logs, compact semantically without dropping middle lines:
const summary = res.truncated ? await compressOutput(res.boundedOutput, 'root cause of build or test failure', { representation: 'text' }) : res.boundedOutput;
```

1. **One-shot detection & execution:** `polyglotBuildTest.detectBuildTestPlan(files, pkgText)` automatically picks Node/TS (`vitest`, `jest`, `mocha`, `node --test`, `tsc --noEmit`), C++17 (`cmake` + `ctest`, `make`, or `g++ -std=c++17`), Rust (`cargo test`), Go (`go test ./...`), or Python (`pytest -q`). For quick single-file workspace-relative smoke tests without a project test harness, use `runPythonSmoke(sh, file, snippet?)`, `runNodeEsmSmoke(sh, file, snippet?)`, or `compileAndRunCppSmoke(sh, sources, { driverCode? })`.
2. **Structured diagnostics first:** Inspect `res.ok`, `res.passed`, `res.failed`, and `res.firstErrors` immediately before reading full logs.
3. **Keep scratch build artifacts out of the workspace:** Out-of-tree CMake/g++ scratch binaries belong under `/tmp` so workspace builds and git status stay clean.
4. **Parallelize independent checks:** Use `await askBatch(prompts, { concurrency: 4, instruction })` for multi-file diagnosis and `await spawnInspector(question, { paths })` for isolated read-only inspection.
