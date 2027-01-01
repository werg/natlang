# Software Engineering Domain Playbook

Solve engineering tasks by composing mounted `.nl` thinking procedures first, using crisp TypeScript helpers (`polyglotBuildTest`, `repoPath`, `tar`, `cron`) strictly for deterministic build/test execution, path normalization, and shell-safe command formatting.

## Core Thinking Loop

1. **Route & Inspect (`routePackages.nl` + preflight):** Identify the exact language, toolchain, test runner, and task contract before editing anything. Never guess filenames, module exports, or test commands.
2. **Reproduce & Localize (`diagnoseAndPatch.nl` + package `.nl` procedures):** Observe the real failing test, compiler error, or missing contract behavior. Narrow to the exact root cause rather than patching symptoms.
3. **Implement Minimally:** Edit only the files required by the root cause and specification. Keep public signatures, existing behavior, and code style intact. Leave zero temporary or debug files behind.
4. **Verify Against the Full Contract (`verifyChange.nl` + `polyglotBuildTest`):** Re-run the relevant build/test suite and check every edge case, boundary condition, return type, exit code, and permission bit. If no local test suite exists, design and run a targeted contract check via `designContractVerification.nl`.
