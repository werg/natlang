# Git Engineering Playbook

1. Inspect state with `git status --short --branch`, `git log --oneline --graph --decorate -n 20`, and `git reflog -n 10` before mutating refs or history.
2. Always set deterministic `user.name` and `user.email` (or `GIT_AUTHOR_*` / `GIT_COMMITTER_*`) in container environments when creating commits so Git never fails on missing identity.
3. For history surgery (`rebase`, `cherry-pick`, `filter-repo`, `bisect`), record the starting SHA first so recovery is a single `git reset --hard <sha>`.
4. Verify line endings, file modes, symlinks, and untracked files with `git diff --check` and `git status --ignored` after applying patches or merges.
