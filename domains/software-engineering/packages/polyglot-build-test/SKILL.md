# Polyglot Build, Test & Contract Verification Playbook

Compose the mounted `.nl` procedures (`diagnoseBuildAndTestFailure.nl`, `designContractVerification.nl`, `inferMissingApiFromTestsAndDocs.nl`, `minimizeRegressionRisk.nl`) with crisp execution mechanics in `polyglotBuildTest.ts` (`detectPolyglotToolchain`, `runPolyglotBuildTest`, `runPythonContractCheck`, `summarizeDiagnostics`).

## First-Principles Polyglot Workflow

1. **Detect Toolchain & Read the Full Test Contract Before Coding:**
   - Use the preflight digest or `polyglotBuildTest.detectPolyglotToolchain(workspaceFiles)` inside `eval` to identify the exact build/test runner immediately (zero guesswork).
   - Read ALL relevant test files and starter files BEFORE editing. When starter files are minimal stubs, use `inferMissingApiFromTestsAndDocs.nl` to extract every exact symbol name, parameter type, exception type, return format, and edge case directly from the tests and instructions.
   - Check for gated tests (`#[ignore]` in Rust, `xtest`/`xit` in Jest, `EXERCISM_RUN_ALL_TESTS` in CMake, `skip` in Ruby/Minitest, `@Disabled` in JUnit) so you verify EVERY test case, not just the first unlocked one!

2. **Fast Reproduce -> Localize -> Minimal Fix Loop:**
   - Run the build/test runner via `polyglotBuildTest.runPolyglotBuildTest(sh, { workspaceFiles })` to capture exact diagnostics (`summarizeDiagnostics`).
   - Always fix the **first** compiler/linker/runtime error before chasing cascading secondary errors.
   - Before touching shared helpers or public interfaces, use `minimizeRegressionRisk.nl` to ensure existing callers and invariants stay intact.

3. **Mandatory Post-Edit Behavioral Verification:**
   - Never return after editing code without running a real behavioral test AFTER your final edit.
   - When a repository has no pre-existing test suite, design and execute a focused contract check (`designContractVerification.nl` + `polyglotBuildTest.runPythonContractCheck` or language-native runner) testing normal cases, boundary/empty/invalid inputs, exact output formats, and exit codes — then clean up temporary scratch scripts before finishing.
