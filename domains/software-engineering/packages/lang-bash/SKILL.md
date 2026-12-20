# Bash & Shell Engineering Playbook

1. Validate syntax immediately with `bash -n <script>` (or `sh -n` for POSIX scripts) before executing.
2. Always quote variable expansions (`"$var"`, `"${arr[@]}"`) and use `--` before untrusted file arguments so filenames with spaces or leading dashes never break commands.
3. Prefer `set -euo pipefail` in Bash scripts, but guard intentional non-zero exit probes (`cmd || status=$?`) so expected failures do not abort the script prematurely.
4. For concurrent worker pools or pipelines, avoid subshell variable loss (use process substitution or temp files rather than `cmd | while read`), wait on explicit PIDs to capture exit codes, and clean up temporary files with `trap`.
5. Check tool dialect differences (`GNU` vs `BSD`/`busybox` flags on `sed`, `awk`, `date`, `stat`, `xargs`, `find`) against the actual container binary before relying on extensions.
