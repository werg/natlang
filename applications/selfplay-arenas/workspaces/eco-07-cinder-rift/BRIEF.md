# Wildfire Cinder Rift (eco-07-cinder-rift)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Ash-Ant Colony** (`ember_hive`) — *Hive Swarm*
- **Rivals**: Cinder Stalkers (apex_predator: Apex Pack); Thermal Flock (adaptive_migrator: Migratory Flock); Char-Scale Vipers (balanced: Venomous Ambushers)
- **Objective**: Time burrows and cave retreats around twin wildfire cycles, then surge into ash-fertilized territory.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Two flammable savanna-canopy basins straddle a scorching volcanic fissure and cool subterranean caverns. Recurring firestorms purge exposed nests and fertilize the soil for explosive ash blooms.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-07-cinder-rift --workspace .
```
