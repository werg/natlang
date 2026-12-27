# Crown of the Emerald Canopy (eco-02-emerald-canopy)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Canopy Mandibles** (`bough_swarm`) — *Hive Swarm*
- **Rivals**: Bough Stalkers (apex_predator: Apex Pack); Emerald Fang (balanced: Venomous Ambushers); Sunwing Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Control the upper canopy blooms while surviving dry-season firestorms and out-maneuvering predators.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Towering rainforest canopies interconnect with mossy marshes and root caverns. Dry-season wildfires periodically sweep the upper boughs, rewarding species that burrow, retreat into refuges, and recolonize fertile ash.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-02-emerald-canopy --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-02-emerald-canopy --inspect-obs
```
