# Shell & Bash Scripting Playbook

Use `verifyShellScript.nl` before executing or finalizing any `.sh`/`.bash` deliverable:

1. **Match dialect to shebang:** Check `sh -n` for `#!/bin/sh` and `bash -n` for `#!/bin/bash` or `#!/usr/bin/env bash`. Never rely on Bashisms in a POSIX `sh` script.
2. **Quote rigorously and fail fast:** Always quote variable and command expansions (`"$var"`, `"$@"`), use `--` before user-supplied operands, guard pipelines and `cd` calls, and clean up temporary files with `trap`.
3. **Verify real execution, not just syntax:** Set executable bits (`chmod +x`) when requested, run the script on actual or representative inputs, check exit code `0`, and inspect the generated output files and stderr directly.
4. **Preserve workspace inputs:** Write only to requested output paths, create parent directories first, and avoid modifying read-only source fixtures.
