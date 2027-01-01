---
description: Profile rival faction behavior patterns from replay telemetry and design adaptive counterplay against aggressive, turtling, economic-boom, or deceptive opponents.
args:
  matchReplayAndRivalProfiles: string
  factionCapabilities: string
returns: "{ detectedOpponentArchetypes: string[]; counterplayTriggers: string[]; adaptiveTactics: string[] }"
readout: json
---
Synthesize adaptive counterplay from `matchReplayAndRivalProfiles` and `factionCapabilities`:

1. Classify each rival's observed posture (`aggression`, `economy`, `expansion`, `diplomacy`, `deception`) using `ctx.lib.profileRivals`.
2. Define observable `counterplayTriggers` and concrete `adaptiveTactics` (punish greedy greed, contain runaway leaders, bait reckless attackers into defended chokepoints, hedge treacherous allies).
