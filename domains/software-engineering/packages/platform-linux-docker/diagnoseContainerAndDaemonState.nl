---
description: Diagnose Linux container, Dockerfile, non-root permission, entrypoint/signal, and background daemon startup failures cleanly.
args:
  taskRequirement: string
  containerOrDaemonDiagnostics: string
returns: { rootCause: string; fixSteps: string[]; runtimeVerificationChecks: string[] }
---
Diagnose the container or daemon failure for `taskRequirement` using `containerOrDaemonDiagnostics`:

1. **Isolate `rootCause`:** Identify wrong `WORKDIR`/`PATH`, missing execute/read/write permissions for the active UID, shell-form `CMD` signal issues, crashed/exited daemon, stale lock/PID file, or missing runtime config/env vars.
2. **Minimal `fixSteps`:** Specify exact configuration, Dockerfile, permission, or service fixes.
3. **Verify (`runtimeVerificationChecks`):** Confirm live process/port health, file permissions, and end-to-end functional output.
