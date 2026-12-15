# Linux & Container Sandbox Playbook

1. Check `git status` and `git diff` before and after edits so temporary build files or failed experiments never linger.
2. Prefer bounded, read-only inspection commands (`rg`, `sed -n`, `head`, `tail`) before mutating files.
3. Never assume outbound network access inside execution sandboxes; rely on locally installed packages and workspace sources.
4. When an exploratory edit fails tests, restore the clean snapshot instead of layering workarounds on top of broken state.
