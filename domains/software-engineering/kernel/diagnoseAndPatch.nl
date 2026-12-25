---
description: Diagnose a software failure and plan the smallest clean patch.
args:
  issueDescription: string
  failingOutput: string
  relevantFiles: Record<string, string>
  mountedPlaybooks: string
returns: { rootCause: string; targetFiles: string[]; patchPlan: string[]; verificationCommand: string }
---
Inspect `issueDescription`, `failingOutput`, and `relevantFiles`, applying any relevant guidance in `mountedPlaybooks`.

1. State the concrete `rootCause` grounded in the observed failure and source code (using `polyglotBuildTest.runPolyglotBuildTest` for structured build/test output, `await compressOutput(output, goal, { representation: 'text' })` for large logs, and `await spawnInspector(question, { paths })` or `await askBatch(prompts, { concurrency: 4, instruction })` for multi-file investigation).
2. Choose the smallest list of `targetFiles` that must change to fix the root cause without breaking existing callers.
3. Write ordered, concrete steps in `patchPlan` describing the exact minimal change to make.
4. Provide a single `verificationCommand` that confirms both the reported fix and existing tests pass.
