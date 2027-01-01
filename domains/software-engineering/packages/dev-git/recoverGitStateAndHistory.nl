---
description: Plan safe recovery of detached HEADs, interrupted rebases/merges, lost commits via reflog/fsck, corrupted index state, or broken submodules.
args:
  targetRepoGoal: string
  gitStateDiagnostics: string
returns: { detectedState: string; safeRecoverySteps: string[]; verificationChecks: string[] }
---
Plan recovery for `targetRepoGoal` using `gitStateDiagnostics`:

1. **Classify `detectedState`:** Identify detached HEAD, unfinished merge/rebase/cherry-pick, orphaned commits in reflog/dangling objects, staged vs unstaged conflict markers, or submodule pointer mismatch.
2. **Safe ordered `safeRecoverySteps`:** Use non-interactive git commands preserving work safely (creating backup refs before destructive resets) and resolving every conflict cleanly.
3. **Verify (`verificationChecks`):** Confirm clean `git status`, exact target branch/commit topology, zero conflict markers, and passing tests.
