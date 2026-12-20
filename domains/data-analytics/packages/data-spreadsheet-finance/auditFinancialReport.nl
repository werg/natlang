---
description: Audit a financial or operational spreadsheet reconciliation plan before emitting report.json.
args:
  briefSummary: string
  inputFileHeaders: string
  reconciliationChecks: string
returns: "{ crossFootValid: boolean; anomalies: string[]; requiredOutputKeys: string[] }"
---
Inspect `briefSummary`, `inputFileHeaders`, and `reconciliationChecks`:

1. Confirm every required CSV/JSON input table has been parsed with accounting-format handling (currency symbols, commas, parenthesized negatives), duplicate-ID filtering, status exclusions, and FX conversion before summation.
2. Set `crossFootValid: false` if any department subtotal, grand total, budget variance, or margin percentage fails cross-foot verification or mixes currencies.
3. Enumerate every discrepancy in `anomalies` and list the exact top-level and nested JSON keys required by `briefSummary` in `requiredOutputKeys`.
