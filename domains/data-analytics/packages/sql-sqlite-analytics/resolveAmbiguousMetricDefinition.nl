---
description: Disambiguate business metrics, evidence hints, filter wording, and exact projected columns in a natural-language SQL question using observed database contents.
args:
  questionAndEvidenceHint: string
  schemaAndSampleValues: string
returns: { exactProjectedColumns: string[]; metricFormula: string; literalFilterBindings: string[]; tieAndNullInterpretation: string }
---
Disambiguate `questionAndEvidenceHint` against `schemaAndSampleValues`:

1. **Exact output columns (`exactProjectedColumns`):** Determine the minimal exact set and order of columns requested by the question (do NOT add unrequested helper columns).
2. **Metric formula (`metricFormula`):** Translate every phrase ("rate", "percentage", "difference", "average per X", "eligible", "active") and any provided evidence/hint formula verbatim into exact SQL expressions.
3. **Filter bindings (`literalFilterBindings`):** Bind every textual filter to the exact observed literal values and date formats in `schemaAndSampleValues`.
4. **Ties & NULLs (`tieAndNullInterpretation`):** Clarify how `NULL`s, zeros, and ties in `MAX`/`MIN`/`ORDER BY` should be handled (`LIMIT 1` vs `RANK()` vs `WHERE col = (SELECT MAX(...))`).
