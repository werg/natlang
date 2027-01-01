---
description: Normalize dates, timestamps, and sequential event ordering across long-context records to answer before/after/between, earliest/latest, and chronological questions exactly.
args:
  question: string
  dateFormatSamples: string
  filteringRule: string
returns: { canonicalDateParserRule: string; inclusiveBoundaryRule: string; orderingChecks: string[] }
---
Design exact temporal parsing and ordering for `question` using `dateFormatSamples` and `filteringRule`:

1. **Canonical date normalization (`canonicalDateParserRule`):** Convert all observed date strings into comparable ISO `YYYY-MM-DD` (or epoch timestamps) with zero locale/MM-DD vs DD-MM ambiguity.
2. **Boundary semantics (`inclusiveBoundaryRule`):** Specify inclusive vs strictly-before/strictly-after endpoints and tie-breaking when two records share the same date.
3. **Checks (`orderingChecks`):** Verify zero unparsed dates and sanity-check min/max dates against the raw file.
