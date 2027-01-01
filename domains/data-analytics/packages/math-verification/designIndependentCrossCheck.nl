---
description: Design an independent second-method Python cross-check (small-n brute force, equation substitution, or high-sample simulation) to verify a mathematical or statistical derivation.
args:
  problemStatement: string
  primaryDerivationAndAnswer: string
returns: { crossCheckMethod: string; pythonCheckOutline: string[]; failureSignals: string[] }
---
Design an independent verification check for `primaryDerivationAndAnswer` on `problemStatement`:

1. **Independent `crossCheckMethod`:** Choose a method structurally independent from the primary derivation (e.g., exact small-`n` enumeration for combinatorics/DP, back-substitution into every original equation/constraint for algebra/calculus, exact `Fraction` vs high-precision `Decimal`, or seeded Monte Carlo for probability/statistics).
2. **Concrete check (`pythonCheckOutline`, `failureSignals`):** Specify exact assertions and tolerance bounds that immediately falsify off-by-one errors, double-counting, dropped cases, or extraneous roots.
