# Data Analytics Answer & Report Writer Playbook

Use `writeAnswer.nl` (and its `write.nl` / `verify.nl` stages) alongside `answerWriterHelpers.ts` (`isValidAnswerContent`, path validation):

1. **Validate path and content before writing:** Ensure the target path is workspace-relative and single-line, and scalar answer strings contain no stray embedded newlines or markdown fences.
2. **Match the exact deliverable contract:** Write clean JSON for `report.json`/`answer.json`, single-statement SQL for `query.sql`, or exact plain value for `answer.txt`.
3. **Verify on disk once:** Confirm the written file parses cleanly and matches the verified result without entering redundant read-back loops.
