---
description: Route a knowledge-work or operations task to the minimal matching domain packages.
args:
  taskSummary: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: string[]
---
Select the smallest set of domain packages from `candidatePackages` needed for `taskSummary`, using `matchedReasons`:

1. Select `long-context-aggregation` (and `answer-writer` when emitting `answer.json`) for large `context.txt` aggregation/counting/classification, deep-research corpora, or multi-hop synthesis across multiple documents.
2. Select `data-catalog-curation` for product/entity matching, schema normalization, or `predictions.json`.
3. Select `ops-invoicing` (and `sys-invoice-math` for 3-way match arithmetic) for accounts-payable invoices, purchase orders, receipts, or vendor-note inspection.
4. Select `ops-incident-triage` for alerts, SRE incidents, SLA escalation, or dependency impact analysis.
5. Select `ops-policy-compliance` for access/expense/compliance policy gates or hard instruction-following formatting constraints.
6. Return only package names appearing in `candidatePackages`, ordered most central first.
