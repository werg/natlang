---
description: Plan an exact quantitative or mathematical derivation, choose the right exact arithmetic representation, and specify an independent numerical verification check.
args:
  problemStatement: string
  requiredOutputFormat: string
returns: { definitionsAndAssumptions: string[]; derivationSteps: string[]; exactRepresentation: "integer" | "fraction" | "decimal" | "float_with_tolerance" | "symbolic_expression"; independentCheckPlan: string; formattingRules: string }
---
Analyze `problemStatement` and `requiredOutputFormat` before writing any calculation script:

1. **Definitions & constraints (`definitionsAndAssumptions`):** Confirm every named variable, domain restriction (positive integers, distinct elements, inclusive/exclusive bounds, modular arithmetic), and geometric or probabilistic definition strictly from `problemStatement`.
2. **Derivation plan (`derivationSteps`):** Outline the clean mathematical decomposition step by step (closed form, recurrence, DP, case split, or inclusion-exclusion).
3. **Exact arithmetic (`exactRepresentation`):** Prefer Python standard-library exact types (`int`, `fractions.Fraction`, `decimal.Decimal`, `math.gcd`, `math.comb`) over floating-point approximations whenever the answer is exact or rational. Do not assume third-party libraries (`sympy`, `numpy`) are installed without checking.
4. **Independent check (`independentCheckPlan`):** Specify a second independent check (e.g. brute-force enumeration on small `n`, substituting the answer back into original equations, checking boundary cases or parity/sum invariants) to run in a workspace-relative script (and clean up any temporary script if not requested).
5. **Formatting (`formattingRules`):** Specify the exact output form (reduced `p/q`, integer, rounded decimal, units omitted/included) expected in `answer.txt`.
