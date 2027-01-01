---
description: Audit deterministic tally tables, subset filters, frequency comparisons, and exact phrasing of the final aggregated answer against the original long-context question.
args:
  question: string
  tallyTableAndTotals: string
  candidateFinalAnswer: string
returns: { verified: boolean; arithmeticOrFilterErrors: string[]; exactAnswerString: string }
---
Audit `tallyTableAndTotals` and `candidateFinalAnswer` against `question`:

1. Verify that sum of label counts equals total filtered records and that any subset constraint (specific user, date range, excluding a category) was applied accurately.
2. Verify comparison direction (`more common` vs `less common`, `most` vs `least`, strict `>` vs tie, exact difference `|A - B|`).
3. Confirm `exactAnswerString` matches the exact label/number/format requested by `question` with zero extra prose.
