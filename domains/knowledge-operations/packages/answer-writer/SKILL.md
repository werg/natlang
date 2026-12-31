# answer-writer

Multi-hop / deep-research answer.json writer.

## Crisp helpers (packages/answer-writer/answerWriterHelpers.ts)

- `buildAnswerJson(answer, supportingDocs?)` — build the canonical {"answer": "...", "supporting_docs": [...]} payload.
- `serializeAnswerJson(answer, supportingDocs?)` — exact JSON text to write to answer.json.
- `validateAnswerJson(payload)` — { ok, errors }; ok only for a non-empty "answer" string plus optional "supporting_docs" string array.
- `parseAnswerJson(text)` — parse + validate; returns payload or null.
- `extractAnswerLetter(answer)` — uppercase A/B/C/D letter or null.

## Crisp helpers (packages/answer-writer/multiHopSynthesis.ts)

- `extractKeywords(question)` — stopword-filtered keyword tokens from a question.
- `parseDocIndex(text)` — parse docs/index.json into { docId, title, file }[].
- `scoreDocText(text, keywords)` — count distinct keywords present in a doc.
- `findRelevantDocs(indexText, docTexts, question, maxResults?)` — rank docs by keyword score; returns [{ docId, title, file, snippet, score }].
- `buildAnswerJson` / `serializeAnswerJson` / `validateAnswerJson` — same as answerWriterHelpers (re-exported).

## Callable folder (packages/answer-writer/answerWriter.nl)

- `answerWriter({ briefSummary, question, corpusNotes })` — chain facts across corpus notes, cross-verify, return { answer }.

## Workflow

1. Read question.md and docs/index.json.
2. `findRelevantDocs(indexText, docTexts, question)` to narrow to the 2-3 candidate docs (do NOT read all docs).
3. Read only the top-ranked docs; chain the hops; cross-verify the answer against the source doc.
4. Write the exact answer to answer.json via `serializeAnswerJson` — no extra fields, no prose, no markdown fences.
5. Never re-read or loop on answer.json after writing; writing it is the final step.

## Graduated Experience

<!-- kb:kb_c851fb3ece7c -->
- **[pkg:answer-writer | lift=0.31]** HotpotQA comparison: answer must be the EXACT shared profession/role wording from the source docs, not a paraphrase. For 'X and Y were both what?', read both docs, find the one role both list verbatim, and copy it exactly (e.g. 'critic' not 'critics'). Cite only the 2 docs that state that shared role.
