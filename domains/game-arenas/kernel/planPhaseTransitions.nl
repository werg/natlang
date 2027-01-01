---
description: Design explicit early, mid, and late-game phase transitions, action diversity rules, synergy combos, and endgame victory pivots for a game-arena doctrine.
args:
  gameRulesAndScoring: string
  regimeAndSynergyTelemetry: string
  currentDoctrineExcerpt: string
returns: "{ earlyPhasePlan: string[]; midPhasePlan: string[]; latePivotPlan: string[]; synergyCombos: string[]; antiSpamGuards: string[] }"
readout: json
---
Design a phase-aware strategic plan for `gameRulesAndScoring` grounded in `regimeAndSynergyTelemetry` and `currentDoctrineExcerpt`:

1. **Phase arc (`earlyPhasePlan`, `midPhasePlan`, `latePivotPlan`):** Separate early-game compounding/scouting/positioning, mid-game tempo/control/containment, and late-game scoring pivot (`ctx.lib.phase(ctx.tick, ctx.maxTicks) === 'late'`).
2. **Synergies & anti-spam (`synergyCombos`, `antiSpamGuards`):** Specify complementary multi-action combinations that trigger synergy bonuses and explicit diversity rotation (`ctx.lib.chooseDiverseAction`) preventing single-action spam decay.
