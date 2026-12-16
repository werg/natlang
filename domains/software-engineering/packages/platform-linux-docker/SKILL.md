# Linux & Container Sandbox Playbook

1. Check `git status` and `git diff` before and after edits so temporary build files or failed experiments never linger.
2. Prefer bounded, read-only inspection commands (`rg`, `sed -n`, `head`, `tail`) before mutating files.
3. Never assume outbound network access inside execution sandboxes; rely on locally installed packages and workspace sources.
4. When an exploratory edit fails tests, restore the clean snapshot instead of layering workarounds on top of broken state.
5. For filesystem-object tasks, use the requested OS operation rather than creating a regular file with matching contents. In particular, symlinks require `ln -s TARGET LINK_NAME` (target first); writing target text to `LINK_NAME` creates a regular file even if it is readable and `test -e` succeeds. Use absolute targets when requested, ensure the destination directory exists, then verify with `test -L`, `readlink`, and access through each link. If a link path already exists, inspect it and remove/replace it safely rather than silently treating it as success.

6. Persist command output explicitly: `env.exec` returns a result object, not text or a file list. Check `result.exitCode`, then pass `result.stdout` to `env.writeFile(path, result.stdout)`. Never pass the result object as content or call `.join()` on it. If an array is needed, split stdout into lines first; preserve stdout unchanged when saving a listing.
7. For recursive wildcard listings, quote the find pattern, select regular files, and use an absolute search root for full paths. Create the output directory and keep the output file outside the search tree. Example (adapt literal paths to the task):
   ```sh
   mkdir -p /app/task_file/output && cd /app/task_file/input && find "$PWD" -type f -name '*.txt' > /app/task_file/output/found_files.txt
   ```
   Check the command exit status, then verify the saved artifact with `test -f`, `wc -l`, and its contents against the requested set. Shell globs and grep regexes differ: use `grep -c '\.txt$'` to count lines ending in .txt, not `grep -c '*.txt'`.
8. On a failed write or type error, fix the producer or argument type before rerunning verification. A missing output file explains cascading content-test failures; pytest cache warnings do not. Do not repeat an unchanged failing check: inspect its exit status/error, repair the cause, then verify once again.

9. For multi-output tasks, list every required destination before acting; create and verify each one, not just the first successful artifact. A directory link does not satisfy a separately requested file link.
10. Symlink retries: on Linux use `ln -sT TARGET LINK_NAME` to prevent an existing directory link from being followed as a destination directory (substitute concrete task paths). Before retrying, inspect the exact link with `ls -ld` and `readlink`: if its target and access checks are correct, leave it alone and advance to the next output. Plain repeated `ln -s` can create an unintended link inside the target directory. Do not create missing source fixtures or force-replace existing objects without authorization.
11. Verify symlinks in the same execution/container namespace that created them, using shell commands through `env.exec`; a host-side file reader may report ENOENT for a valid absolute container target. Check `test -L`, `readlink`, `ls -ld`, and target access (`test -d` for directory links, `test -f` and reading for file links) for every destination. If a command fails repeatedly, stop replaying it: inspect state and change the action. Missing separate outputs require creation, not retries of already-correct outputs.
12. Create any required script file before running `chmod +x`, validate the full script with `sh -n` (or `bash -n`) before executing, and verify the script produces all requested outputs directly on real inputs rather than masking a broken script externally.
13. In POSIX `#!/bin/sh`, use `=` / `!=` for string comparisons (not `-ne`), keep `;;` strictly inside `case ... esac`, and avoid early `exit` before required output writes.
