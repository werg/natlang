# POSIX & Bash Shell Engineering Playbook

Compose `verifyShellScript.nl` and `debugShellAndPipelineFailure.nl` whenever writing, auditing, or repairing shell scripts, CLI wrappers, and data pipelines.

## First-Principles Shell Craft

1. **Strict Mode, Shebang & Portability:**
   - Start Bash scripts with `#!/usr/bin/env bash` and `set -euo pipefail` (or `#!/bin/sh` + `set -eu` for strict POSIX `/bin/sh` — never use Bashisms like `[[`, arrays, `pipefail`, or process substitution `<(...)` inside `#!/bin/sh`!).
   - Verify LF (`\n`) line endings — a trailing `\r` on the shebang (`#!/bin/bash\r`) causes cryptic `No such file or directory` errors!
2. **Quoting, Word Splitting & Glob Safety:**
   - Always double-quote every variable expansion (`"$var"`, `"$@"`) unless intentional splitting is documented; use `--` before variable filenames (`rm -f -- "$path"`, `grep -F -- "$pat"`) so filenames starting with `-` are never parsed as flags.
   - Iterate files safely with `find ... -print0 | while IFS= read -r -d '' f; do ...` instead of `for f in $(ls ...)`.
3. **Pipelines, Subshells & Exit Codes:**
   - Remember that `cmd1 | cmd2` runs pipeline stages in subshells (so variable assignments inside a piped `while read` loop do NOT survive after the loop — use process substitution `< <(...)` or redirection instead!).
   - Beware `set -e` combined with `grep` returning exit 1 on zero matches or `((count++))` evaluating to 0 (`count=$((count + 1))` is safe).
   - Register cleanup with `trap 'rm -rf -- "$tmp"' EXIT` when creating temp files via `mktemp`.
4. **Verification:** Always check `bash -n script.sh` (or `sh -n`), ensure executable bits (`chmod +x`), and execute with realistic inputs including spaces, empty args, and failure paths.
