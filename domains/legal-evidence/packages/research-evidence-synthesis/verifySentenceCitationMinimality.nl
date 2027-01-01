---
description: Audit sentence-level scientific citations for exact 0-based bounds, sufficiency, minimality, and strict empty-evidence enforcement on NOT_ENOUGH_INFO verdicts.
args:
  verdictsPayload: string
  citedSentenceTexts: string
returns: { valid: boolean; trimmedCitations: string[]; missingEvidenceFlags: string[] }
---
Audit `verdictsPayload` against `citedSentenceTexts`:

1. **Sufficiency & minimality (`trimmedCitations`, `missingEvidenceFlags`):** Verify every `SUPPORT`/`CONTRADICT` entry cites the smallest self-sufficient set of decisive sentences (typically 1–3 sentences per doc) and drops irrelevant intro/methods filler.
2. **Abstention hygiene:** Verify every `NOT_ENOUGH_INFO`/`NEUTRAL` entry has strictly empty `evidence: []`.
3. **Verdict (`valid`):** Return `true` only if all indices are in bounds, minimal, and logically decisive.
