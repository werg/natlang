---
description: Verify that a candidate answer matches exact requested granularity, spelling/casing, numeric/date format, and JSON or plain-text file schema with zero extraneous commentary.
args:
  questionAndFormatSpec: string
  candidateAnswer: string
  sourceEvidenceSnippets: string
returns: { formatValid: boolean; normalizedAnswer: string; issuesFixed: string[] }
---
Audit `candidateAnswer` against `questionAndFormatSpec` and `sourceEvidenceSnippets`:

1. Confirm exact match to required granularity (label vs count vs entity vs date vs structured JSON), verbatim spelling/casing from `sourceEvidenceSnippets`, and absence of extra prose or markdown wrappers.
2. Emit the exact `normalizedAnswer` ready to persist to disk.
