---
description: Optimize combinatorial package bids with winner's-curse shading or fractional-Kelly LMSR market positions with Bayesian order-flow fusion.
args:
  engineFamily: string
  marketAndValuationSummary: string
  synergiesOrFactorStructure: string
  budgetAndRiskLimits: string
returns: "{ targetBundleOrPositions: string[]; shadingOrSizingRule: string; infoProbePlan: string; riskAndCurseGuards: string[]; workerDirectiveRules: string[] }"
readout: json
---
Analyze `engineFamily`, `marketAndValuationSummary`, `synergiesOrFactorStructure`, and `budgetAndRiskLimits` to optimize auction or prediction-market execution.

1. Identify `targetBundleOrPositions` maximizing true expected net surplus after synergies, conflicts, and market impact.
2. Define exact `shadingOrSizingRule` (common-value winner's-curse discount or fractional-Kelly sizing).
3. Specify `infoProbePlan` deciding when `probe_demand` or `buy_signal` has positive value of information.
4. State `riskAndCurseGuards` preventing negative-surplus overbidding, eligibility drops, or drawdown spikes.
5. Output concise `<360`-char conditional `workerDirectiveRules`.
