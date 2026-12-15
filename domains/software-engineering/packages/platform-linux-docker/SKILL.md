# Linux & Container Sandbox Playbook

1. Check `git status` and `git diff` before and after edits so temporary build files or failed experiments never linger.
2. Prefer bounded, read-only inspection commands (`rg`, `sed -n`, `head`, `tail`) before mutating files.
3. Never assume outbound network access inside execution sandboxes; rely on locally installed packages and workspace sources.
4. When an exploratory edit fails tests, restore the clean snapshot instead of layering workarounds on top of broken state.
5. For filesystem-object tasks, use the requested OS operation rather than creating a regular file with matching contents. In particular, symlinks require `ln -s TARGET LINK_NAME` (target first); writing target text to `LINK_NAME` creates a regular file even if it is readable and `test -e` succeeds. Use absolute targets when requested, ensure the destination directory exists, then verify with `test -L`, `readlink`, and access through each link. If a link path already exists, inspect it and remove/replace it safely rather than silently treating it as success.
