# The Sunken Archipelago (hex-04-sunken-archipelago)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Corsair Synod** (`corsair`) — *Bold sea-raiders seizing exposed harbors and relics.*
- **Rivals**: Coral Thalassocracy (diplomatic: Maritime diplomats securing peaceful sea-lanes while hoarding relics.); Beacon Wardens (fortress: Lighthouse garrison commanders guarding sea chokepoints.); Pelagic Crown (balanced: Adaptive fleet marshals shifting between trade and naval landings.)
- **Objective**: Maintain unbroken port supply networks and secure the Sunken Sanctuary and Deep Vault relics.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Scattered island realms project naval supply across port sea-lanes to plunder sunken coral sanctuaries.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-04-sunken-archipelago --workspace .
```
