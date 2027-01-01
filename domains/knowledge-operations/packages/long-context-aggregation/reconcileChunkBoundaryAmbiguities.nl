---
description: Reconcile records that span chunk boundaries, have ambiguous labels, or failed strict JSON extraction during coarse-batched long-context classification.
args:
  questionAndTaxonomy: string
  ambiguousOrMissingRecords: string
returns: { resolvedLabels: Record<string, string>; boundaryFixes: string[] }
---
Resolve the borderline or missing items in `ambiguousOrMissingRecords` strictly under `questionAndTaxonomy`:

1. Assign each item ID exactly one label from the allowed taxonomy, grounded strictly in its text and carried-over header/user/date context.
2. Note any boundary parsing fix (`boundaryFixes`) needed so no trailing or split record is lost.
