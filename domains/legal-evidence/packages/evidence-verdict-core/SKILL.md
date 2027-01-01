# Verdict Payload Core & Borderline Reconciliation Playbook

Compose `auditVerdictPayload.nl`, `reconcileBorderlineVerdicts.nl`, and `auditSchemaCompleteness.nl` with crisp deterministic JSON/schema validators (`verdictJson`, `verdictValidation`).

## First-Principles Verdict Quality Control
1. **Exact Label Vocabulary & Schema:** Match the task's exact label casing and spelling (`entailed`/`contradicted`/`not_mentioned`, `SUPPORT`/`CONTRADICT`/`NOT_ENOUGH_INFO`, `present`/`absent`, or enumerated array of category/article IDs) and exact top-level JSON structure (map vs array of objects).
2. **Complete ID Coverage:** Every single hypothesis ID, clause ID, or claim ID from the input file MUST appear exactly once in the output JSON — zero missing IDs, zero invented IDs, zero duplicate keys.
3. **Borderline Second-Look (`reconcileBorderlineVerdicts.nl`):** Before writing the final file, re-check the 2–4 hardest borderline items (especially silence-vs-negation and carve-out clauses) strictly against their operative text spans, then validate deterministically and write clean formatted JSON.
