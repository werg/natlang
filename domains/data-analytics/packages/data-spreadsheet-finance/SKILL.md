# Financial Spreadsheet & CSV Reconciliation Playbook

Compose the `.nl` thinking procedures (`interpretFinancialTable.nl`, `reconcileLedgerAndVariance.nl`, `auditFinancialReport.nl`) with exact arithmetic in `financeMath.ts` (`parseAccountingNumber`, `roundHalfUp`, `convertToBaseCurrency`, `computeMarginPct`, `computePercentageChange`, `weightedAverage`, `deduplicateByKey`):

1. **Interpret table structure & units before computing (`interpretFinancialTable.nl`):** Check for multi-row headers (unit banners + years), indented subtotal/total rows (never double-count totals into averages or sums), footnote scale qualifiers (`in thousands`, `in millions`), and parenthesized negatives `($1,250.50)` -> `-1250.5`.
2. **Deduplicate, filter, and convert FX in exact order (`reconcileLedgerAndVariance.nl`):** Deduplicate by transaction ID and drop voided/excluded records first; convert native currencies to base currency before summing across regions; keep full precision during intermediate arithmetic and round only final reported values via `roundHalfUp`.
3. **Never downgrade or drop stated units:** Preserve the exact scale requested by the prompt and table/narrative context (e.g. `million` vs `thousand`, percentage vs decimal ratio).
4. **Cross-foot every output (`auditFinancialReport.nl`):** Verify department subtotals sum to the grand total, `net_income == revenue - cogs - opex`, `variance == actual - budget`, and zero-denominator guards hold before writing `report.json` or `answer.json`.
