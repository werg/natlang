# Analytical Answer & Report Writer Playbook

Compose `writeAnswer.nl` and `validateDeliverableContract.nl` with `answerWriterHelpers` before finalizing any deliverable file (`answer.txt`, `answer.json`, `answer.sql`, `report.json`, `summary.csv`).

## First-Principles Output Contract Hygiene
1. **Exact Path & File Format:** Match the exact relative path, filename, extension, JSON keys/types, CSV header/delimiter, or plain-text single-value format requested in the prompt.
2. **No Extra Noise:** Never wrap raw answers in markdown code fences (` ```sql ` / ` ```json `) or explanatory prose when the verifier parses the file directly as SQL, JSON, CSV, or a single number/string.
3. **Read-Back Verification:** After writing the deliverable, read the file back and validate syntax (`JSON.parse`, CSV row count, or read-only SQLite execution for `.sql`) and confirm zero stray scratch files remain in the workspace.
