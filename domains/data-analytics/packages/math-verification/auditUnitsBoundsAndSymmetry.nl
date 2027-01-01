---
description: Audit a quantitative result using dimensional/unit consistency, probability/monotonicity bounds, limiting cases, and exact answer-format requirements.
args:
  problemStatement: string
  candidateAnswer: string
  derivationSummary: string
returns: { passedAudit: boolean; unitOrBoundIssues: string[]; edgeCaseChecks: string[]; exactFormatRequired: string }
---
Audit `candidateAnswer` and `derivationSummary` against `problemStatement`:

1. **Bounds & units (`unitOrBoundIssues`):** Check dimensional consistency, valid range (e.g., probabilities in `[0, 1]`, variances `>= 0`, positive lengths/counts, integer divisibility), and sign.
2. **Symmetry & limits (`edgeCaseChecks`):** Verify behavior on trivial/symmetric/boundary cases (`0`, `1`, equal parameters, degenerate triangles/intervals) and verify no division-by-zero or domain-violation roots survived.
3. **Output contract (`passedAudit`, `exactFormatRequired`):** Confirm exact requested format (integer, reduced fraction, decimal places, LaTeX/plain number, units included vs omitted).
