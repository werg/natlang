---
description: NatLang-native software-engineering domain kernel that routes, diagnoses, patches, and verifies engineering tasks by composing mounted .nl procedures and crisp build/test mechanics.
args:
  taskPrompt: string
  domainId: string
  mountedPackages: string[]
  workspaceFiles: string[]
returns: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }
---
Solve `taskPrompt` in the software-engineering sandbox by composing the mounted `.nl` kernel and package procedures directly:

1. **Inspect & reproduce first:** Use `eval` (`await read(...)`, `await sh(...)`, `await spawnInspector(...)`) and mounted package `.nl` procedures (`reproducePytest`, `diagnoseNativeBuild`, `checkTypeScript`, `verifyShellScript`, `diagnoseNetworkService`, `discoverServices`, `planGitOperation`) to observe the exact failing behavior or specification before editing any file.
2. **Plan the minimal clean fix with `diagnoseAndPatch`:** For non-trivial bugs, multi-file changes, or failing test suites, call `diagnoseAndPatch(issueDescription, failingOutput, relevantFiles, mountedPlaybooks)` to isolate the root cause, target files, patch plan, and exact verification command.
3. **Apply clean edits and compress large logs:** Write targeted edits with `write_file` / `await write(...)` (never leaving temporary scratch files in the workspace) and use `await compressOutput(handleOrText, goal, { representation: "text" })` whenever build/test output is oversized.
4. **Verify end-to-end before returning:** Run the real build/test suite and verify every contract requirement, file path, exit code, and permission bit, then return a concise summary of what changed and what passed.
