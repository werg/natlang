---
description: Diagnose whether a widening pairs or basket spread represents temporary liquidity/mean-reversion noise versus a structural cointegration break driven by fundamentals or regime shift.
args:
  pairDefinitionAndHistory: string
  spreadZScoreAndHalfLife: string
  recentNewsAndFilings: string
returns: "{ regimeStatus: 'mean_reverting' | 'drifting' | 'structural_break'; safeToFade: boolean; evidence: string[]; riskControlAction: string }"
readout: json
---
Evaluate `pairDefinitionAndHistory`, `spreadZScoreAndHalfLife`, and `recentNewsAndFilings`:

1. Check for fundamental divergence drivers (earnings/guidance revision, M&A/activism, regulatory shock, credit downgrade, persistent hedge-ratio drift, or exploding half-life).
2. Classify `regimeStatus`: set `safeToFade: false` immediately if a fundamental shock explains the move — never average down into a structural break!
3. Specify exact `riskControlAction` (hold, flatten, re-estimate beta, or switch to trend/momentum).
