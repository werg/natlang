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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-02-emerald-canopy --workspace .
```
