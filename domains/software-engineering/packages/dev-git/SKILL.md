# Git Repository & History Engineering Playbook

Compose `planGitOperation.nl` and `recoverGitStateAndHistory.nl` for branching, merging, rebasing, conflict resolution, bisecting, submodules, and repository recovery.

## First-Principles Git Discipline

1. **Inspect Complete State Before Mutating Anything:**
   - Run `git status --short --branch`, `git log --oneline --graph --decorate -n 20`, `git branch -a`, `git tag`, and `git reflog -n 15` (when recovering lost commits) before any destructive or history-rewriting operation.
   - Check for in-progress states (`.git/MERGE_HEAD`, `.git/rebase-merge`, `.git/CHERRY_PICK_HEAD`, detached `HEAD`, dirty worktree, untracked files, or uninitialized submodules).
2. **Safe History & Conflict Resolution:**
   - When resolving merge/rebase conflicts, inspect BOTH sides (`ours` vs `theirs` vs merge-base `git show :1:<file> :2:<file> :3:<file>`) and verify zero conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`) remain AND tests pass before continuing.
   - Use non-interactive flags (`GIT_EDITOR=true`, `--no-edit`, explicit `-m`, `git config user.name/user.email` locally if unset in sandbox) so git never hangs waiting for an interactive editor.
   - When rewriting history or recovering dropped commits, use `git reflog` / `git fsck --lost-found` and anchor safe refs before running `reset --hard` or `filter-branch`/`rebase`.
3. **Verification:** Re-check `git status`, `git log --oneline --graph -n 15`, `git diff`, and run repository tests to verify both commit graph integrity and working-tree correctness.
