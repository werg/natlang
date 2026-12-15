---
description: Build a focused Python reproduction command before editing code.
args:
  issueDescription: string
  testFiles: string[]
returns: { command: string; rationale: string }
---
Choose the fastest, most targeted `pytest` or `unittest` command to reproduce `issueDescription` given `testFiles`.

1. Prefer running a single relevant test file from `testFiles` with `-q` over running the full suite.
2. If no existing test covers the failure, propose a concise `python3 -c "..."` one-liner that reproduces the bug deterministically.
3. Explain briefly in `rationale` why that command isolates the failure.
