---
description: Plan deterministic financial ledger deduplication, exclusion filtering, FX normalization, and subtotal/variance reconciliation before computing final aggregates.
args:
  briefSummary: string
  ledgerSchema: string
  fxAndRulesContext: string
returns: { deduplicationKey: string; exclusionFilters: string[]; fxConversionOrder: string; reconciliationChecks: string[] }
---
Plan the ledger reconciliation pipeline from `briefSummary`, `ledgerSchema`, and `fxAndRulesContext`:

1. **Deduplication (`deduplicationKey`):** Identify the primary transaction key and exact rule for keeping first/latest rows and reporting dropped duplicate counts.
2. **Exclusions (`exclusionFilters`):** List every status/type filter (voided, cancelled, draft, intercompany, missing required fields) specified by the brief.
3. **Currency normalization (`fxConversionOrder`):** Confirm that every native-currency line item is converted via its exact FX rate before any cross-region summation, keeping full floating/decimal precision during intermediate accumulation and rounding only at final reporting.
4. **Cross-foot checks (`reconciliationChecks`):** List exact accounting identities to assert (`sum(subtotals) == grand_total`, `net_income == revenue - cogs - opex`, `variance == actual - budget`, zero-denominator guards on margins and percentage changes).
