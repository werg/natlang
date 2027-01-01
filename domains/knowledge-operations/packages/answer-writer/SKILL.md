# Exact-Granularity Answer Writer Playbook

Compose `answerWriter.nl`, `extractExactAnswerSpan.nl`, and `auditExactAnswerFormat.nl` with `answerWriterHelpers` (`serializeAnswerJson`).

## First-Principles Answer Precision
1. **Exact Granularity:** Match what the question literally asks for (exact entity name, exact numeric count, exact category label, exact date format, or exact JSON schema) — never pad a single-value answer with explanatory sentences unless a `rationale` field is explicitly requested.
2. **Verbatim Grounding:** Copy proper nouns, labels, and identifiers verbatim from primary evidence so spelling, punctuation, and casing never drift.
3. **Validate Serialization:** Serialize cleanly with `answerWriterHelpers.serializeAnswerJson` (for JSON deliverables) or clean plain text (for `answer.txt`), verify read-back, and confirm zero stray temporary files remain.
