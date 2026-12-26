---
description: Route a competitive game-arena task to the minimal set of strategy, economy, stealth, coalition, and swarm-delegation capability packages.
args:
  taskSummary: string
  engineFamily: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: "{ selectedPackages: string[]; primaryPackage: string; rationale: string }"
readout: json
---
Select the smallest set of packages from `candidatePackages` needed to solve the arena task described in `taskSummary` for `engineFamily`, using the crisp cues in `matchedReasons`.

1. Pick the `primaryPackage` matching `engineFamily` and core victory mechanics:
   - `"spatial-grand-strategy"` for `grand-strategy-hex`, `maritime-archipelago`, and `fleet-armada`.
   - `"market-and-colony-economy"` for `guild-markets`, `colony-frontier`, and `ecological-dominion`.
   - `"stealth-and-info-warfare"` for `syndicate-espionage` and `cyber-grid-wars`.
   - `"asymmetric-coalition-politics"` for `civic-chronicle` and `dungeon-lords`.
2. Always include `"swarm-delegation"` whenever present in `candidatePackages`, because every arena doctrine must direct weaker tactical worker models via `ctx.delegate` and `worker_directives.json`.
3. Include a secondary domain package only if `taskSummary` explicitly combines cross-cutting mechanics (e.g., coalition diplomacy or covert heat inside a spatial or economic world).
4. Return only package names that appear in `candidatePackages` in `selectedPackages`, ordered most central first, with a concise `rationale`.
