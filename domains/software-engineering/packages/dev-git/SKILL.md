# Git Repository Operations Playbook

Use `planGitOperation.nl` before executing multi-step or history-sensitive Git operations:

1. **Inspect before mutating:** Check `git status --short --branch`, `git log --oneline -n 10`, and active merge/rebase state first.
2. **Stay non-destructive and explicit:** Stage only explicit paths, use non-interactive flags (`--no-edit`, `--no-pager`), and preserve unrelated working-tree changes.
3. **Verify final state:** Confirm exact branch, commit graph, diff, and absence of conflict markers or stray untracked files.
