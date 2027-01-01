---
description: NatLang-native software-engineering domain kernel that routes, reproduces, diagnoses, patches, and verifies engineering tasks by composing mounted .nl procedures and crisp build/test mechanics.
args:
  taskPrompt: string
  domainId: string
  mountedPackages: string[]
  workspaceFiles: string[]
returns: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }
---
Solve `taskPrompt` in the software-engineering sandbox by composing the mounted `.nl` kernel and package procedures directly:

1. **Observe the workspace and contract first:** Read the task prompt, README/spec files, and key source files via `eval` (`await read(...)`, `await ls()`, `await spawnInspector(...)`). When a build/test suite exists, run `polyglotBuildTest.runPolyglotBuildTest(sh, files)` to observe the real baseline before changing any code.
2. **Delegate diagnosis to mounted `.nl` procedures:**
   - Call `diagnoseAndPatch(issueDescription, failingOutput, relevantFiles, mountedPlaybooks)` to isolate the concrete root cause, minimal target files, ordered patch steps, and verification command.
   - Use package-specific `.nl` procedures where relevant: `diagnoseBuildAndTestFailure` and `designContractVerification` (polyglot/untested repos), `reproducePytest` and `designPythonPatch` (Python), `checkTypeScript` and `planTypeScriptFix` (TypeScript/Node), `verifyShellScript` (Bash/POSIX), `diagnoseNativeBuild` (C/C++), `planGitOperation` (Git), `diagnoseNetworkService` (HTTP/TLS/network), `recoverArtifactExecution` and `auditEnvironmentAndPermissions` (Linux/Docker), `createArchive` (tar), and `discoverServices` (cron/systemd).
3. **Apply minimal, invariant-preserving edits:** Write clean targeted edits using `write_file` / `await write(...)`. Compress oversized compiler or test logs with `await compressOutput(output, goal, { representation: "text" })` rather than dumping raw logs. Never leave scratch scripts or temporary files in the workspace.
4. **Verify end-to-end with `verifyChange`:** Re-run the full relevant build/test suite (or a targeted contract check when no suite exists), inspect `git status` / `git diff`, and call `verifyChange(taskPrompt, diffSummary, verificationOutput)` to confirm every requirement, edge case, exit code, and permission bit is satisfied before returning a concise summary.
