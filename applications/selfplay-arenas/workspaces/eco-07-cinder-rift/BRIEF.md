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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-07-cinder-rift --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-07-cinder-rift --inspect-obs
```
