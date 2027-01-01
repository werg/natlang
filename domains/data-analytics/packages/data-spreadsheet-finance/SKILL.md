# Financial Tables, Spreadsheets & Accounting Reconciliation Playbook

Compose the mounted `.nl` procedures (`interpretFinancialTable.nl`, `reconcileLedgerAndVariance.nl`, `auditFinancialReport.nl`, `resolveAccountingBasisAndPeriod.nl`, `verifyMultiTableCrossFoot.nl`) with exact arithmetic helpers in `financeMath.ts` (and Python `decimal.Decimal` / `fractions.Fraction`).

## First-Principles Financial & Spreadsheet Craft

1. **Decode Table Structure, Units & Signs Before Computing (`interpretFinancialTable.nl`, `resolveAccountingBasisAndPeriod.nl`):**
   - Inspect multi-row headers, merged period labels (`Three Months Ended` vs `Year Ended`, `FY2024` vs `Q4 2024`), footnote markers (`(1)`, `*`), currency codes (`$`, `€`, `£`), and scale notes (`in thousands`, `in millions`, `except per share data`).
   - Treat accounting parentheses `(1,234)` as **negative `-1234`** and dashes `-` / `—` as zero/not-applicable depending on column context; strip currency symbols, commas, and footnote superscripts cleanly via `financeMath`.
   - Never mix unit scales (e.g., dividing millions by raw share count or adding thousands to units) without normalizing every operand to a single explicit base unit first!

2. **Exact Accounting & Metric Formulas:**
   - **Growth / Variance:** `YoY % = (current - prior) / abs(prior) * 100` (check sign when prior is negative — flag basis shift explicitly!).
   - **Margins & Ratios:** `Gross Margin = (Revenue - COGS) / Revenue`; `Operating Margin = Operating Income / Revenue`; `Basis Points (bps) = percentage_points * 100` (`1% = 100 bps`).
   - **Ledgers & FX Reconciliation:** Deduplicate exact duplicate postings, separate credits/refunds/reversals from gross revenue, apply period-matched FX rates with explicit base/quote direction (`USD/EUR` vs `EUR/USD` — verify direction by magnitude!), and check `sum(lines) == subtotal == total` (`verifyMultiTableCrossFoot.nl`).

3. **Zero Rounding Drift:**
   - Perform ALL intermediate calculations in exact `Decimal` or full float precision; round ONLY at the final presentation step according to the exact precision requested by the prompt.
   - Cross-foot every horizontal and vertical subtotal (`auditFinancialReport.nl`) before writing the final report or answer file.
