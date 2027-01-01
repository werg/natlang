---
description: Design heat-budgeted recon, honeypot/counter-intel traps, feints, and surgical high-value exfiltration plans for espionage and cyber-warfare arenas.
args:
  exposureAndHeatState: string
  knownEnemyAssetsAndDefenses: string
returns: "{ heatBudgetRule: string; reconAndTrapPlan: string[]; surgicalStrikeConditions: string[]; abortOrCooldownTriggers: string[] }"
readout: json
---
Design covert operations from `exposureAndHeatState` and `knownEnemyAssetsAndDefenses`:

1. Enforce strict heat/exposure headroom (`heatBudgetRule`, `abortOrCooldownTriggers`) so covert assets never get swept in bulk.
2. Pair active recon and honeypot placement (`reconAndTrapPlan`) with high-EV `surgicalStrikeConditions` once defenses or rival cooldowns open a window.
