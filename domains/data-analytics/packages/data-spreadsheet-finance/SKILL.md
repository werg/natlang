# Financial Spreadsheet & CSV Reconciliation Playbook

Use `financeMath.ts` exports in `eval` (`parseAccountingNumber`, `roundHalfUp`, `convertToBaseCurrency`, `computeMarginPct`, `deduplicateByKey`) alongside `auditFinancialReport.nl` before writing `report.json`.

1. **Parse accounting strings deterministically in code.** Never eyeball CSV numbers. Handle currency prefixes (`$`, `€`, `£`), thousands separators (`,`), whitespace, and accounting parenthesized negatives like `($1,250.50)` -> `-1250.5`.
2. **Deduplicate and filter invalid rows before aggregating.** Inspect transaction IDs for duplicate records, voided/cancelled statuses, or missing required fields as specified in `README.md`/`BRIEF.md`. Record exact counts of dropped duplicates and excluded rows if requested.
3. **Convert currencies before summing across regions.** Multiply each native amount by its exact currency rate in `fx_rates.csv` (or `fx_rates.json`), keeping full floating precision during intermediate sums and rounding only at the final reported line item (`roundHalfUp(val, 2)`).
4. **Cross-foot every subtotal and variance.** Check that `sum(department totals) == grand total` (within rounding tolerance), `net_income == revenue - cogs - opex`, `budget_variance == actual - budget`, and `gross_margin_pct == round((revenue - cogs) / revenue * 100, 2)` when `revenue != 0`.
