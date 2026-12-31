# sys-answer-writer

Write final answer/report files for data-analytics tasks with verification.

## Graduated Experience

<!-- kb:kb_a43302dd29b4 -->
- **[pkg:sys-answer-writer | lift=0.25]** Math/quantitative deliverable: compute and double-check the simplified answer, then write only the final answer to answer.txt via await write('answer.txt', answer) (or sys-answer-writer writeAnswer.nl).

<!-- kb:kb_aec7f906142a -->
- **[pkg:sys-answer-writer | lift=0.25]** Answer path: use resolveAndValidateAnswerPath from answerPathShared.ts (re-exported by answerPath.ts and math-verification/verifyAnswerHelpers.ts). Never write outside the workspace.
