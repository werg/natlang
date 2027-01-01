---
description: Audit Linux/container execution environment issues (paths, mounts, permissions, environment variables, missing binaries, process state) and plan a clean fix.
args:
  symptom: string
  workspaceLayout: string
  environmentProbe: string
returns: { rootCause: string; pathAndMountChecks: string[]; permissionAndEnvFixes: string[]; verificationCommand: string }
---
Diagnose the Linux or container runtime issue described by `symptom`, `workspaceLayout`, and `environmentProbe`:

1. **Path & mount mapping (`pathAndMountChecks`):** Reconcile container paths (such as `/app`, `/workspace`) against the actual current working directory and symlinks. Verify that inputs exist, output parent directories exist, and scripts do not hardcode invalid absolute paths.
2. **Permissions, ownership & environment (`permissionAndEnvFixes`):** Check execute bits (`chmod +x`), shebang interpreters (and CRLF line endings `\r\n` that cause `No such file or directory`), `PATH`, `LD_LIBRARY_PATH`, `PYTHONPATH`, working-directory assumptions, and read-only filesystem mounts.
3. **Minimal fix & proof (`rootCause`, `verificationCommand`):** State the concrete root cause and provide one exact command that proves the fixed artifact executes cleanly with exit code 0 and expected output.
