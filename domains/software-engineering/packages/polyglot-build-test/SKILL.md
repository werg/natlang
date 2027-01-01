# Polyglot Build & Test Playbook

Compose the `.nl` thinking procedures (`diagnoseBuildAndTestFailure.nl`, `designContractVerification.nl`) with the crisp execution mechanics in `polyglotBuildTest.ts`:

```ts
const files = await ls();
const pkgText = files.includes('package.json') ? String(await read('package.json')) : undefined;
const res = await polyglotBuildTest.runPolyglotBuildTest(sh, files, { packageJsonText: pkgText });
const digest = res.ok ? res.boundedOutput : polyglotBuildTest.summarizeDiagnostics(res.boundedOutput).compactText;
```

1. **One-shot detection & execution:** `polyglotBuildTest.runPolyglotBuildTest(sh, files, { packageJsonText })` automatically selects Node/TS (`vitest`, `jest`, `mocha`, `node --test`, `tsc --noEmit`), C/C++ (`cmake` + `ctest`, `make`, or `g++ -std=c++17`), Rust (`cargo test`), Go (`go test ./...`), or Python (`pytest -q`).
2. **Diagnose failures cleanly:** Pass structured diagnostics to `diagnoseBuildAndTestFailure.nl` to separate the first causal error from cascading noise before editing code.
3. **Contract verification when no local test harness exists:** Call `designContractVerification.nl`, then execute the targeted check in one call:
   - Python: `polyglotBuildTest.runPythonContractCheck(sh, file, snippet)` (`py_compile` + workspace-root import + edge-case assertions).
   - Node ESM: `polyglotBuildTest.runNodeEsmContractCheck(sh, file, snippet)` (`node --check` + workspace-relative ESM import; never write scratch ESM scripts into `/tmp` where relative imports break).
4. **Always finish with a clean workspace:** Verify `git status --short` shows only intended task deliverables.
