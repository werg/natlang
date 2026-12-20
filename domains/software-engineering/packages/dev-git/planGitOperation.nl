---
description: Plan a safe, reversible Git operation for repository repair, history inspection, or merge resolution.
args:
  taskPrompt: string
  repoState: string
returns: "{ startingGuard: string; steps: string[]; verificationCommands: string[] }"
---
Given `taskPrompt` and `repoState`:

1. Record a recovery guard (tag or starting commit SHA) before any destructive ref or history rewrite.
2. Break the Git change into ordered, non-interactive CLI steps (explicitly handling identity config and merge/rebase conflicts).
3. Provide verification commands (`git status`, `git log`, `git diff`, test suite) confirming the desired tree and commit graph.
