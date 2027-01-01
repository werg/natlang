---
description: Audit a completed software patch and its verification output against the task specification, edge cases, and workspace hygiene before finishing.
args:
  taskPrompt: string
  diffSummary: string
  verificationOutput: string
  changedFiles: string[]
returns: { ready: boolean; unmetRequirements: string[]; regressionRisks: string[]; hygieneIssues: string[]; nextAction: string }
---
Review `diffSummary`, `verificationOutput`, and `changedFiles` strictly against `taskPrompt`:

1. **Specification coverage:** Check every explicit requirement in `taskPrompt` (requested filenames, function/class signatures, CLI flags, output format, exit codes, permissions). Record any missing or partially met item in `unmetRequirements`.
2. **Evidence of execution:** Confirm `verificationOutput` shows real passing execution of the modified code (not merely syntax checks or skipped tests). Flag assertions that were weakened, mocked away, or not exercised in `regressionRisks`.
3. **Workspace hygiene:** Inspect `changedFiles` for stray scratch files (`verify.py`, `/tmp` leaks, debug prints, unintended edits outside the task scope) and list any in `hygieneIssues`.
4. **Verdict:** Set `ready: true` only when `unmetRequirements`, `regressionRisks`, and `hygieneIssues` are all empty; otherwise set `ready: false` and give the single highest-priority concrete fix in `nextAction`.
