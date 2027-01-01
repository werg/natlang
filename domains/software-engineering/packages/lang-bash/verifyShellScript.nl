---
description: Audit a POSIX or Bash shell script for quoting, exit-code, portability, path, and idempotency bugs and plan deterministic verification.
args:
  scriptPath: string
  scriptContent: string
  intendedBehavior: string
returns: { shellDialect: "bash" | "sh"; issues: string[]; verificationCommands: string[]; safeToExecute: boolean }
---
Review `scriptContent` at `scriptPath` against `intendedBehavior`:

1. **Dialect & header:** Match the shebang (`#!/usr/bin/env bash` / `#!/bin/bash` vs `#!/bin/sh`). Flag Bash-only constructs (`[[ ]]`, arrays, `pipefail`, process substitution) inside a `#!/bin/sh` script. Check strict error handling (`set -euo pipefail` in Bash, `set -eu` in POSIX `sh`) and whether intentional non-zero exits (e.g. `grep` no-match) are guarded.
2. **Quoting, paths & whitespace:** Flag unquoted variable expansions (`$var` -> `"$var"`), word-splitting bugs on filenames containing spaces or globs, unsafe `cd` without failure checks, relative-vs-absolute path assumptions, and missing parent directory creation (`mkdir -p`).
3. **Idempotency & side effects:** Check that re-running the script does not corrupt state, clobber input files, leave temp files behind (`trap ... EXIT`), or swallow stderr/exit codes in pipelines.
4. **Verification:** Provide exact `verificationCommands` starting with syntax check (`bash -n` or `sh -n`), permission check (`chmod +x` if executable), and a real execution check on representative inputs inspecting both stdout/stderr, output files, and exit code.
