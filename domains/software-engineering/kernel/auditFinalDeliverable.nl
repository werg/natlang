---
description: Perform a final pre-return audit of workspace diffs, behavioral test evidence, file hygiene, permissions, and contract completeness before finishing a software task.
args:
  taskPrompt: string
  editedFiles: string[]
  testEvidence: string
  workspaceStatus: string
returns: { readyToReturn: boolean; missingRequirements: string[]; hygieneIssues: string[]; followUpChecks: string[] }
---
Audit the completed work against `taskPrompt`, `editedFiles`, `testEvidence`, and `workspaceStatus`:

1. **Requirement completeness (`missingRequirements`):** Verify every deliverable, symbol signature, output path, error contract, and edge case requested in `taskPrompt` is implemented and backed by real execution evidence in `testEvidence` (never assume untested code works).
2. **Behavioral verification:** Confirm tests actually ran AFTER the final edit to every code file, with exit code 0 and zero skipped/masked failures.
3. **Workspace hygiene (`hygieneIssues`):** Flag any stray temporary files, debug prints, build clutter outside expected paths, unintended edits to existing tests, broken executable permission bits (`chmod +x` on CLI scripts), or wrong line endings/encodings.
4. **Decision (`readyToReturn`, `followUpChecks`):** Set `readyToReturn: true` only when zero requirements are missing and zero blocking hygiene issues remain; otherwise list the exact minimal `followUpChecks` to execute before returning.
