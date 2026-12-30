# answer-writer

Multi-hop / deep-research answer.json writer.

## Crisp helpers (packages/answer-writer/answerWriterHelpers.ts)

- `buildAnswerJson(answer, supportingDocs?)` — build the canonical {"answer": "...", "supporting_docs": [...]} payload.
- `serializeAnswerJson(answer, supportingDocs?)` — exact JSON text to write to answer.json.
- `validateAnswerJson(payload)` — { ok, errors }; ok only for a non-empty "answer" string plus optional "supporting_docs" string array.
- `parseAnswerJson(text)` — parse + validate; returns payload or null.
- `extractAnswerLetter(answer)` — uppercase A/B/C/D letter or null.

## Callable folder (packages/answer-writer/answerWriter.nl)

- `answerWriter({ briefSummary, question, corpusNotes })` — chain facts across corpus notes, cross-verify, return { answer }.

## Workflow

1. Read BRIEF.md, question.json, and every relevant chunk/doc file.
2. Chain the facts across chunks to find the intermediate event that caused the final outcome.
3. Cross-verify the exact answer across the notes.
4. Write the exact answer to answer.json via `serializeAnswerJson` — no extra fields, no prose, no markdown fences.
5. Never re-read or loop on answer.json after writing; writing it is the final step.
