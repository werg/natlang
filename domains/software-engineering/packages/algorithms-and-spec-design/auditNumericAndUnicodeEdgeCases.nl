---
description: Audit numerical precision, sign/modulo semantics, Unicode/encoding handling, and timezone/calendar edge cases in a software implementation.
args:
  specExcerpt: string
  implementationExcerpt: string
  language: string
returns: { numericRisks: string[]; unicodeAndEncodingRisks: string[]; boundaryTestMatrix: string[]; recommendedFixes: string[] }
---
Audit `implementationExcerpt` (in `language`) against `specExcerpt`:

1. **Numeric & precision risks (`numericRisks`):** Check integer overflow, signed negative modulo semantics (Euclidean vs truncated), integer vs float division, floating-point rounding/NaN/Inf, zero/negative edge inputs, and exact decimal/rational needs.
2. **Text & time risks (`unicodeAndEncodingRisks`):** Check UTF-8 byte vs char indexing, `\r\n` vs `\n` normalization, case-folding/locale dependence, empty/whitespace-only strings, and leap-year/DST/timezone pitfalls.
3. **Actionable fixes (`boundaryTestMatrix`, `recommendedFixes`):** Provide concrete edge-case test vectors and minimal code fixes for every real risk found.
