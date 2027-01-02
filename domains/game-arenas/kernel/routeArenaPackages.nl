---
description: Route a competitive game-arena task across all 26 engine families and composed comp-* arenas to the minimal set of capability and swarm-delegation packages.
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
   - `"spatial-grand-strategy"` for `grand-strategy-hex`, `maritime-archipelago`, `fleet-armada`, `orbital-megastructure`, and `nomad-steppe`.
   - `"market-and-colony-economy"` for `guild-markets`, `colony-frontier`, `ecological-dominion`, and `rail-barons`.
   - `"stealth-and-info-warfare"` for `syndicate-espionage` and `cyber-grid-wars`.
   - `"asymmetric-coalition-politics"` for `civic-chronicle`, `dungeon-lords`, `arcane-conclave`, and `bio-lab-crisis`.
   - `"scientific-causal-discovery"` for `causal-alchemy-lab` and `kepler-observatory`.
   - `"formal-deduction-and-consensus"` for `forensic-syndicate`, `byzantine-mesh`, and `bug-bounty-duel`.
   - `"algorithmic-search-and-optimization"` for `tactical-board-gauntlet`, `foundry-scheduler`, and `drone-swarm-control`.
   - `"mechanism-design-and-negotiation"` for `spectrum-auction-house`, `oracle-exchange`, and `treaty-tribunal`.
   - For composed `comp-*` engines, inspect `taskSummary` and `matchedReasons` to choose the primary package matching the composed topology, info regime, and victory rule (e.g., `scientific-causal-discovery` for `exact_law_deduction`, `mechanism-design-and-negotiation` for `sealed_bid_auctions` or `sharpe_wealth`, `formal-deduction-and-consensus` for `byzantine_contradictions`, `spatial-grand-strategy` for `spatial_graph`).
2. Always include `"swarm-delegation"` whenever present in `candidatePackages`, because every arena doctrine must direct weaker tactical worker models via `ctx.delegate` and `worker_directives.json`.
3. Include at most one secondary domain package when `taskSummary` explicitly bridges two pillars (e.g., `algorithmic-search-and-optimization` alongside `formal-deduction-and-consensus` for `bug-bounty-duel`, or alongside `mechanism-design-and-negotiation` for `spectrum-auction-house`, or `spatial-grand-strategy` alongside `algorithmic-search-and-optimization` for `drone-swarm-control`).
4. Return only package names that appear in `candidatePackages` in `selectedPackages`, ordered most central first, with a concise `rationale`.
