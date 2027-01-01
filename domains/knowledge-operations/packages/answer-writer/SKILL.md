# Answer Writer Playbook

Compose `answerWriter.nl` and `extractExactAnswerSpan.nl` with deterministic JSON builders/validators in `answerWriterHelpers.ts` (`buildAnswerJson`, `serializeAnswerJson`, `validateAnswerJson`, `parseAnswerJson`, `extractAnswerLetter`, `parseDocIndex`):

1. **Synthesize and normalize before writing:** Chain supporting facts with `answerWriter.nl` (or `synthesizeMultiHopChain.nl`), then pass the candidate answer through `extractExactAnswerSpan.nl` so the final value matches the exact requested granularity and verbatim wording from source documents.
2. **Validate and serialize cleanly:** Build and check the payload with `buildAnswerJson` + `validateAnswerJson`, then write `serializeAnswerJson(...)` directly to `answer.json` with zero markdown fences or extraneous keys.
3. **Finish cleanly:** Write `answer.json` once validated; avoid redundant read-back loops.
