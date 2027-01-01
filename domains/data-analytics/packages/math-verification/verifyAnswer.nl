---
description: Verify that a quantitative answer matches the derivation, independent verification output, and exact formatting contract before writing the final file.
args:
  problemSummary: string
  derivedAnswer: string
  verificationStdout: string
  expectedFormat: string
returns: { verified: boolean; finalAnswer: string; issues: string[] }
---
Check `derivedAnswer` against `problemSummary`, `verificationStdout`, and `expectedFormat`:

1. Confirm `verificationStdout` actually executed cleanly and agrees with `derivedAnswer` (including reduced fractions `gcd(p, q) == 1`, exact sign, units, and required rounding).
2. Confirm `finalAnswer` contains ONLY the exact requested answer string (no surrounding explanation, LaTeX wrappers unless requested, or trailing stray text).
3. Return `verified: true` only when the derivation and independent check agree completely and `issues` is empty.
