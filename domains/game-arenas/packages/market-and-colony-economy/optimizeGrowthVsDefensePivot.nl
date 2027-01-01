---
description: Optimize the economic compounding horizon versus defensive/liquidity buffer and late-game liquidation pivot in market, colony, and ecology arenas.
args:
  resourceAndMarketState: string
  remainingTicks: number
  hazardAndUpkeepForecast: string
returns: "{ investVsHarvestMode: 'compound' | 'stabilize' | 'harvest_pivot'; reserveFloors: string[]; arbitrageOrBuildPriorities: string[] }"
readout: json
---
Balance economic growth and survival from `resourceAndMarketState`, `remainingTicks`, and `hazardAndUpkeepForecast`:

1. Invest in compounding production ONLY when payback period `< remainingTicks`; switch to `'harvest_pivot'` once late-game payback no longer clears remaining ticks.
2. Enforce explicit `reserveFloors` against upkeep, power/ecology collapse, and price shocks while prioritizing highest-ROI `arbitrageOrBuildPriorities`.
