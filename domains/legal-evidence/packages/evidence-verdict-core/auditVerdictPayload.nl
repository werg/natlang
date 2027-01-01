---
description: Audit a complete legal or research verdict JSON payload for label-evidence consistency, completeness, and schema compliance before writing to disk.
args:
  taskRequirements: string
  payloadPreview: string
  validatorErrors: string[]
returns: { approved: boolean; semanticMismatches: string[]; fixSteps: string[] }
---
Review `payloadPreview` and `validatorErrors` against `taskRequirements`:

1. **Resolve deterministic errors first:** Every item in `validatorErrors` (missing IDs, duplicate IDs, invalid labels, out-of-bounds spans/sentences, empty evidence on positive verdicts, non-empty evidence on abstention verdicts) must be fixed before approval.
2. **Check semantic consistency (`semanticMismatches`):** Flag any entry where the rationale contradicts the chosen label, where abstention labels carry stray citations, or where output wrapper keys (`verdicts` array vs `{ "verdicts": ... }` object vs `{ "violated_articles": ... }`) deviate from `taskRequirements`.
3. Return `approved: true` only when both `validatorErrors` and `semanticMismatches` are empty.
