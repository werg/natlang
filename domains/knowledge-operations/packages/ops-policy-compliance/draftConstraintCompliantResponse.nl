---
description: Plan and self-audit a response subject to hard formatting, structural, lexical, or policy constraints before deterministic verification with verifyResponse.ts.
args:
  promptRequirements: string
  parsedConstraintsJson: string
  draftResponse: string
returns: { constraintChecklist: { constraint: string; satisfied: boolean; fixIfNeeded: string }[]; revisedResponse: string; verifyConfigHint: string }
---
Audit `draftResponse` against every explicit constraint in `promptRequirements` and `parsedConstraintsJson`:

1. **Enumerate every hard constraint:** Paragraph count, exact paragraph dividers (e.g. `***`), exact starting/ending words per paragraph, forbidden words (whole-word and case checks), required keywords with minimum frequency, exact section headers, bullet/JSON/markdown rules, word/character bounds, and exact postscript/casing rules.
2. **Repair violations cleanly (`revisedResponse`):** Produce a complete, natural `revisedResponse` that satisfies 100% of listed constraints simultaneously without introducing accidental forbidden words or extra trailing paragraphs.
3. **Pair with crisp check (`verifyConfigHint`):** Specify the exact `verifyResponse(revisedResponse, options)` call to confirm deterministic pass (`ok === true`) before writing the deliverable.
