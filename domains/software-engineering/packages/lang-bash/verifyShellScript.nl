---
description: Plan a safe, minimal edit and verification pass for a shell script or CLI pipeline task.
args:
  taskPrompt: string
  scriptSummary: string
  observedError: string
returns: "{ rootCause: string; shellDialect: 'bash' | 'posix'; checks: string[]; patchSteps: string[] }"
---
Analyze `taskPrompt`, `scriptSummary`, and `observedError` to design a minimal shell fix:

1. Identify whether the target requires strict POSIX `sh` or `bash` features (arrays, `pipefail`, `[[`).
2. Isolate quoting, exit-code propagation, subshell scope, or GNU/POSIX flag mismatches causing `observedError`.
3. List exact syntax and edge-case checks (spaces in paths, empty input, non-zero exit codes) to run via `bash -n` / `sh -n` and targeted test invocations.
4. Provide ordered `patchSteps` that preserve unrelated CLI flags and output formatting.
