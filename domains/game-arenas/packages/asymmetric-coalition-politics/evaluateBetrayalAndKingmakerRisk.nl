---
description: Evaluate alliance stability, runaway-leader containment, kingmaker risk, and optimal late-game betrayal or defensive-hedge timing in coalition-politics arenas.
args:
  scoreboardAndDiplomaticHistory: string
  tickAndPhaseInfo: string
returns: "{ leaderToContain: string; alliancePosture: 'cooperate' | 'hedge' | 'pivot_betray'; civicSafetyFloors: string[]; mailboxStrategy: string[] }"
readout: json
---
Analyze `scoreboardAndDiplomaticHistory` at `tickAndPhaseInfo`:

1. Identify the true score/tempo leader (`leaderToContain`) and whether an ally is about to cross an unstoppable victory threshold.
2. Choose `alliancePosture` balancing cooperation gains against late-game betrayal timing while maintaining strict `civicSafetyFloors` and crisp, purposeful `mailboxStrategy`.
