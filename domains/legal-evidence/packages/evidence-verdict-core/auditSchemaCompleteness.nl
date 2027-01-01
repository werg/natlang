---
description: Audit a verdict JSON payload for complete input-ID coverage, exact label vocabulary, valid evidence types, and absence of stray keys before persisting to disk.
args:
  expectedIdsAndSchema: string
  candidatePayloadPreview: string
returns: { schemaValid: boolean; missingOrExtraIds: string[]; labelOrTypeErrors: string[]; fixesRequired: string[] }
---
Audit `candidatePayloadPreview` against `expectedIdsAndSchema`:

1. Check 1-to-1 coverage between required input IDs and output entries (`missingOrExtraIds`).
2. Check exact label strings/casing, integer span/sentence types, non-empty evidence on positive/negative verdicts, and strictly empty evidence on abstention verdicts (`labelOrTypeErrors`).
3. Report exact `fixesRequired` if `schemaValid` is `false`.
