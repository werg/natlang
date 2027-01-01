---
description: Diagnose Linux process, socket/port, symlink, permission, mount, cron, and filesystem state issues systematically before applying repairs.
args:
  symptom: string
  observedSystemState: string
returns: { rootCause: string; stateRepairs: string[]; permissionAndPathChecks: string[]; postRepairVerification: string[] }
---
Diagnose the Linux/filesystem/process issue described in `symptom` using `observedSystemState`:

1. **Pinpoint `rootCause`:** Identify exact path mismatches, dangling symlinks, CRLF shebangs, missing `+x` or directory `+rx` bits, wrong UID/GID ownership, port conflicts, stale PID/lock files, or misconfigured unit/cron/daemon entries.
2. **Minimal `stateRepairs` & `permissionAndPathChecks`:** List exact idempotent commands to fix permissions, paths, configs, or running services without collateral damage to unrelated host files.
3. **Verification (`postRepairVerification`):** Specify clean post-fix checks (fresh invocation, `stat`, `ss`/`ps`, exit code 0, and exact artifact presence/content).
