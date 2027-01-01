---
description: Design dynamic chokepoint control, supply-line defense, fog-of-war recon routing, and concentrated multi-unit flank assaults for spatial strategy arenas.
args:
  mapGraphAndVisibilitySummary: string
  unitAndSupplyState: string
returns: "{ chokepointPriorities: string[]; reconTargets: string[]; forceConcentrationPlan: string[]; supplyLineGuards: string[] }"
readout: json
---
Plan spatial operations from `mapGraphAndVisibilitySummary` and `unitAndSupplyState`:

1. Compute high-centrality chokepoints and vulnerable supply links dynamically from the node graph (never hardcoded IDs).
2. Route scouts to `unexploredAdj` frontier nodes (`ctx.lib.trackFog`), concentrate strike units for decisive local numerical superiority (`forceConcentrationPlan`), and protect exposed rear supply nodes (`supplyLineGuards`).
