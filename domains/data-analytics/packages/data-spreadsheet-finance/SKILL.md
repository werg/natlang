# Financial Spreadsheet & CSV Reconciliation Playbook

Use `financeMath.ts` exports in `eval` (`parseAccountingNumber`, `roundHalfUp`, `convertToBaseCurrency`, `computeMarginPct`, `deduplicateByKey`) alongside `auditFinancialReport.nl` before writing `report.json`.

1. **Parse accounting strings deterministically in code.** Never eyeball CSV numbers. Handle currency prefixes (`$`, `€`, `£`), thousands separators (`,`), whitespace, and accounting parenthesized negatives like `($1,250.50)` -> `-1250.5`.
2. **Deduplicate and filter invalid rows before aggregating.** Inspect transaction IDs for duplicate records, voided/cancelled statuses, or missing required fields as specified in `README.md`/`BRIEF.md`. Record exact counts of dropped duplicates and excluded rows if requested.
3. **Convert currencies before summing across regions.** Multiply each native amount by its exact currency rate in `fx_rates.csv` (or `fx_rates.json`), keeping full floating precision during intermediate sums and rounding only at the final reported line item (`roundHalfUp(val, 2)`).
4. **Cross-foot every subtotal and variance.** Check that `sum(department totals) == grand total` (within rounding tolerance), `net_income == revenue - cogs - opex`, `budget_variance == actual - budget`, and `gross_margin_pct == round((revenue - cogs) / revenue * 100, 2)` when `revenue != 0`.

## Graduated Experience

<!-- kb:kb_5d3df38f04ca -->
- **[pkg:data-spreadsheet-finance | lift=0.25]** Math/quantitative reasoning task: read problem.md, verify the derivation with a quick Python script, then write ONLY the final simplified answer to answer.txt. The verifier fails with 'missing answer.txt' if the file is never written. After computing the answer, ALWAYS write it to answer.txt (e.g. via a heredoc or python open().write()). Do not stop after printing to stdout.

<!-- kb:kb_c6081b981d28 -->
- **[pkg:data-spreadsheet-finance | lift=0.63]** SEC Financial Table Analytics (FinQA VRTX/2006/page_113 — SEC financial table (VRTX 2006): 2007 total operating leases = $31,852k; non-Kendall-Square (other operating leases) = $17,290k; 17,290/31,852 = 54.28%. Verified arithmetic in Python (Kendall 22,718 + sublease -8,156 + other 17,290 = 31,852). Wrote answer.txt.

<!-- kb:kb_69a907ad24b3 -->
- **[pkg:data-spreadsheet-finance | lift=0.30]** For SEC financial-table range/spreadsheet tasks, use financialRange.ts helpers: parseFinancialCsv(csvText) -> rows, extractPriceColumn(rows) -> number[], computeRange(prices) -> max-min, formatAnswer(value) -> string. Read financial_table.csv, extract the price column, compute range, write answer.txt.

<!-- kb:kb_8bc3306cad28 -->
- **[pkg:data-spreadsheet-finance | lift=0.50]** TAT-QA hybrid table+text: when a footnote/paragraph says 'X includes the following components', the answer is the component rows ONLY — exclude the Total/subtotal/grand-total row and any header/unit rows. Report the scale from the table's unit note (e.g. 'in thousands' -> 'thousand'). Write answer.json as {"answer": [component labels], "scale": "thousand"}.

<!-- kb:kb_1d33229c5f98 -->
- **[pkg:data-spreadsheet-finance | lift=0.50]** TAT-QA table+text analytics: when the narrative paragraphs state the table unit (e.g. 'in millions'), compute sum(quantity x price) and write answer.json with the SAME scale — never downgrade 'million' to 'thousand'. Use computeWeightedTotal(rows, scale) and extractNarrativeScale(paragraphs) from weightedTotal.ts; verify the scale matches the paragraphs before writing.

<!-- kb:kb_1241d811d56a -->
- **[pkg:data-spreadsheet-finance | lift=0.31]** TAT-QA table+text analytics: extract the exact 2019 U.S. tax reform charge from table.csv (NOT the sum of all non-operating adjustments). Use extractRowValue(csvText, "U.S. tax reform charge", 2019) from financialRange.ts — it parses the 2-row header (units row + year row), finds the label column, and returns the single value (146). Do not sum 1343+512+146 or treat the first row as the header.
