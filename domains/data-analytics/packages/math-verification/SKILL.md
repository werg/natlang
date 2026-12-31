# math-verification

Deterministic math/quantitative reasoning: read problem.md, verify derivation with a quick Python script, write the final answer to answer.txt.

## Graduated Experience

<!-- kb:kb_f9f5bbc85ba3 -->
- **[pkg:math-verification | lift=0.50]** Math/quantitative reasoning: write the verification script to a RELATIVE path inside the workspace (e.g. verify.py), never an absolute path like /tmp/verify.py or /app/verify.py — absolute paths escape the workspace root and fail with 'Permission denied' / 'No such file or directory'. Run it with python3 verify.py, then write ONLY the final answer to answer.txt.

<!-- kb:kb_9230c9d01d1a -->
- **[pkg:math-verification | lift=0.40]** Code/distance problems: use verifyCodeAnswer from verifyCodeAnswer.ts to check every pair is >= minDistance apart and that answer.txt matches. Do NOT write a covering-number script.
