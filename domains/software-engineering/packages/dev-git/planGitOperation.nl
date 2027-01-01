---
description: Plan a safe, non-destructive Git operation (inspection, branching, merging, cherry-pick, bisect, conflict resolution, or patch extraction) grounded in live repository state.
args:
  goal: string
  gitStatusAndLog: string
returns: { safetyChecks: string[]; orderedCommands: string[]; rollbackPlan: string; verificationCommands: string[] }
---
Plan the Git workflow for `goal` using `gitStatusAndLog`:

1. **Safety checks (`safetyChecks`):** Verify current branch/detached HEAD state, uncommitted changes, untracked files, and whether a rebase/merge/cherry-pick is already in progress. Never recommend destructive history rewrites (`reset --hard`, `clean -fd`, force-push) unless explicitly required and safe.
2. **Ordered commands (`orderedCommands`):** Provide exact, minimal, non-interactive Git commands (`--no-edit`, explicit paths on `git add` / `git commit`, exact refs).
3. **Rollback & verification (`rollbackPlan`, `verificationCommands`):** Note the starting commit hash/reflog recovery path and specify exact `git status`, `git log`, and `git diff` commands to verify the resulting repository state.
