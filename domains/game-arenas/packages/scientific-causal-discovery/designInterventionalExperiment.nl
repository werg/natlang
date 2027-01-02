---
description: Design an optimal sequence of do()-interventions, confounder checks, empirical pairwise catalyst residual probes, and synthesis control vectors for a causal discovery arena.
args:
  worldSummary: string
  observedLogSummary: string
  currentEstimates: string
  budgetRemaining: number
returns: "{ nextProbes: string[]; confounderCandidates: string[]; catalystScreeningPlan: string[]; synthesisStrategy: string; workerDirectiveRules: string[] }"
readout: json
---
Analyze `worldSummary`, `observedLogSummary`, `currentEstimates`, and `budgetRemaining` to plan the next causal-discovery steps.

1. Specify `nextProbes` to finish paired `do(X=+2)` / `do(X=-2)` interventions across all unprobed upstream variables before spending budget on pairwise probes.
2. Identify `confounderCandidates` where observational correlation is large (`|r| >= 0.5`) while interventional ATE is near zero (`|ATE| < 0.25`).
3. Outline `catalystScreeningPlan` using pairwise `do(a, b)` residual screening (`joint - linearPred`) without hardcoding reagent pairs.
4. Formulate `synthesisStrategy` mapping discovered linear parents and empirical catalysts into bounded `<=3`-intervention target vectors.
5. Output concise `<360`-char conditional `workerDirectiveRules` matching the engine's exact worker roles.
