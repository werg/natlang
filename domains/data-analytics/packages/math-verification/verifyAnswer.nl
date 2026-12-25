---
description: Verify a math/quantitative derivation and write the final answer to answer.txt.
args:
  problemText: string
  derivation: string
  answer: string
returns: "{ verified: boolean; answerFile: string; answerText: string; steps: string[] }"
---
Given problemText, derivation, and answer:

1. Confirm the derivation is consistent with the problem statement and that the final answer is the simplified result (number, fraction, or exact expression).
2. Confirm the answer is non-empty and trimmed.
3. Return the verified flag, the answer file path (default answer.txt), the exact trimmed answer text, and the ordered write steps (write ONLY the final answer to answer.txt, then confirm it exists).
