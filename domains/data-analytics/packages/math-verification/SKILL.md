# Quantitative & Mathematical Verification Playbook

Compose `planQuantitativeDerivation.nl`, `designIndependentCrossCheck.nl`, `auditUnitsBoundsAndSymmetry.nl`, and `verifyAnswer.nl` with crisp verification scripts (`verifyAnswerHelpers`, `verifyScript`).

## First-Principles Quantitative Rigor

1. **Derive Structurally First, Then Compute Exactly (`planQuantitativeDerivation.nl`):**
   - Translate the problem into exact variables, constraints, domain bounds (integer vs real, positive vs non-negative, inclusive vs exclusive endpoints, with vs without replacement, labeled vs unlabeled objects), and objective before writing code.
   - Use Python `fractions.Fraction`, `decimal.Decimal`, `math.comb`/`math.perm`/`math.gcd`, or `sympy` (when installed) so intermediate arithmetic has **zero** floating-point rounding drift.

2. **Mandatory Independent Cross-Check (`designIndependentCrossCheck.nl`):**
   - Never rely on a single formula alone! Verify every closed-form derivation against a **second independent method**:
     - Small-`n` brute-force enumeration (`itertools`) matching your recurrence/closed form for `n = 1, 2, 3, 4, 5`.
     - Direct numerical integration / Monte Carlo simulation (`>= 100k` samples) checking probability/expectation derivations within `3*SE`.
     - Plugging candidate roots/solutions directly back into every original equation and inequality constraint (checking for extraneous roots from squaring or dividing by zero!).

3. **Dimensional, Bounds & Symmetry Audit (`auditUnitsBoundsAndSymmetry.nl`):**
   - Check units/dimensions, probability bounds `[0, 1]`, monotonicity, extreme limiting cases (`n=0`, `p=0`, `p=1`, symmetric inputs), and exact requested output format (reduced fraction `p/q`, exact integer, decimal rounded to `k` places, or symbolic expression) before writing the final answer via `verifyAnswer.nl`.
