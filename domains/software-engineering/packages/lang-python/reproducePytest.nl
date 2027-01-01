---
description: Choose the narrowest pytest or Python reproduction command and isolate the first failing assertion or traceback.
args:
  issueSummary: string
  testFiles: string[]
  recentOutput: string
returns: { command: string; suspectFiles: string[]; failureType: string; diagnosisHint: string }
---
Given `issueSummary`, `testFiles`, and `recentOutput`:

1. Pick the narrowest deterministic `pytest` (or `python3 -m unittest`) `command` using `-q --tb=short` targeting only the failing test file/nodeid first, using workspace-relative paths via `repoPath.repoRelativePath`.
2. Identify the primary `suspectFiles` from the innermost application frame of the traceback (skipping framework internals).
3. Classify `failureType` (`assertion`, `exception`, `import_error`, `fixture_error`, `collection_error`, `timeout`) and provide a concise `diagnosisHint` pointing to the exact discrepancy to inspect next.
