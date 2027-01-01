# Software Engineering Domain Playbook

Solve software engineering, polyglot implementation, systems debugging, and CLI/environment tasks from first principles by composing mounted `.nl` thinking procedures with crisp TypeScript helpers (`polyglotBuildTest`, `repoPath`, `tar`, `cron`) strictly for deterministic build/test execution, path normalization, and shell-safe command formatting.

## Core First-Principles Loop

1. **Read the Contract & Inspect Before Editing (`routePackages.nl`, `decomposeSpecAndEdgeCases.nl`, `inferMissingApiFromTestsAndDocs.nl`):**
   - Inspect workspace layout, build manifests (`CMakeLists.txt`, `Cargo.toml`, `go.mod`, `package.json`, `pyproject.toml`, `Makefile`, `build.gradle`, `Gemfile`), starter stubs, and test files first.
   - Never guess exported symbol names, namespaces, class/method signatures, return types, CLI flags, exit codes, or file paths. Derive every contract detail from the prompt, starter headers/stubs, and tests.
   - Check whether the task asks for library functions, a CLI script, a running service, a generated artifact, or an in-place bug fix, and identify how the independent verifier will invoke your work.

2. **Reproduce & Localize Root Cause (`diagnoseAndPatch.nl`, `diagnoseBuildAndTestFailure.nl`, language `.nl` procedures):**
   - Run the existing test suite or minimal reproduction command early to observe the real compiler error, failing assertion, traceback, or missing behavior.
   - Trace back to the **first** true fault (compiler/import/path/type/logic/boundary/state/environment), never masking symptoms or editing tests unless explicitly asked to fix a test.
   - For systems/CLI/runtime tasks (`systems-debug-and-forensics`, `platform-linux-docker`, `net-http-tls`), inspect actual exit codes, `stderr`, file permissions, symlinks, environment variables, listening sockets, and installed tool versions before modifying anything.

3. **Design & Implement Minimally (`selectAlgorithmAndComplexity.nl`, language patch `.nl` procedures):**
   - Choose data structures and algorithms that satisfy worst-case time/memory bounds and deterministic ordering cleanly without premature complexity.
   - Handle boundary conditions systematically from first principles: empty/singleton/duplicate inputs, zero/negative/NaN/infinity, integer vs float division, Unicode/UTF-8/line endings, timezone-naive vs aware timestamps, case sensitivity, immutability of caller-owned arguments, and clean resource disposal (closing files, sockets, child processes).
   - Keep edits tightly scoped to the files required by the task; preserve existing public exports, module structure, and backward compatibility.

4. **Verify Behaviorally & Audit Deliverables (`verifyChange.nl`, `designContractVerification.nl`, `auditFinalDeliverable.nl`):**
   - After EVERY code edit, run a real behavioral verification command (native test suite via `polyglotBuildTest.runPolyglotBuildTest`, compiler + runtime assertions, or targeted end-to-end CLI/HTTP/artifact check). Static syntax checks alone are never sufficient.
   - When tests pass, double-check tricky edge cases from your spec decomposition, verify exact output file paths/permissions/formats, and remove any temporary debug scripts or stray artifacts (`git status` / file listing check) before returning.

## Latency & Composition Discipline
- Prefer one consolidated `eval` inspection pass to read manifests, starter files, and tests rather than 6–10 tiny serial shell calls.
- Invoke mounted `.nl` procedures selectively for genuine architectural, diagnostic, or edge-case reasoning; never loop a nested `.nl` call per file or per test case.
- Keep shell outputs bounded (filter or inspect failing test output first rather than dumping thousands of lines of build logs).
