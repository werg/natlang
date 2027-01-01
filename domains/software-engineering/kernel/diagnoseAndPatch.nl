---
description: Diagnose a software failure, isolate its true root cause, and plan the smallest invariant-preserving patch and verification command.
args:
  issueDescription: string
  failingOutput: string
  relevantFiles: Record<string, string>
  mountedPlaybooks: string
returns: { rootCause: string; targetFiles: string[]; patchPlan: string[]; edgeCasesToCheck: string[]; verificationCommand: string }
---
Inspect `issueDescription`, `failingOutput`, and `relevantFiles`, applying relevant engineering guidance from `mountedPlaybooks`.

1. **Isolate the concrete `rootCause`:** Trace the failure from the first real error or assertion mismatch back to the exact logic, type, boundary condition, encoding, path, or configuration bug in the source code. Distinguish primary errors from cascading secondary errors.
2. **Select the smallest `targetFiles`:** Include only files that must change to fix the root cause cleanly without breaking existing callers, public exports, or unrelated tests. Never modify existing tests merely to make them pass unless the task explicitly asks to fix a broken test.
3. **Write a concrete, ordered `patchPlan`:** Describe each code or configuration change specifically (function/symbol, exact behavioral invariant, error handling, resource/file cleanup) so the edit can be applied cleanly in one pass.
4. **Enumerate `edgeCasesToCheck`:** List concrete boundary conditions that commonly trip fixes in this area (empty/null inputs, off-by-one indices, whitespace/Unicode/path separators, exit codes, concurrent/idempotent re-runs, backward compatibility).
5. **Specify `verificationCommand`:** Provide one deterministic command that exercises both the new/fixed behavior and the surrounding existing test suite.
