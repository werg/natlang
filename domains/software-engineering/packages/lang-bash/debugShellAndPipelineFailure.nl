---
description: Diagnose shell script failures, quoting/splitting bugs, subshell variable loss, pipefail/grep exit traps, and POSIX vs Bash incompatibilities.
args:
  scriptContent: string
  failingOutputAndExitCode: string
returns: { rootCause: string; portabilityAndQuotingFixes: string[]; testCases: string[] }
---
Diagnose the shell failure in `scriptContent` and `failingOutputAndExitCode`:

1. **Pinpoint `rootCause`:** Identify unquoted spaces/globs, CRLF line endings, Bashisms under `/bin/sh`, lost variable state inside piped subshells, `set -e` tripping on benign non-zero returns (`grep`, `((0))`), or missing `chmod +x` / `PATH` assumptions.
2. **Clean fixes (`portabilityAndQuotingFixes`):** Specify minimal edits preserving exact CLI flag, stdout/stderr, and exit-code contracts.
3. **Behavioral tests (`testCases`):** Include normal inputs, paths with spaces/leading dashes, empty inputs, and error exit codes.
