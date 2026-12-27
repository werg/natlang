# Tidal Symbiosis Estuary (eco-08-symbiotic-estuary)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Polyp Grazers** (`coral_gardeners`) — *Symbiotic Grazer*
- **Rivals**: Estuary Flock (adaptive_migrator: Migratory Flock); Tide-Weaver Hive (swarm_expand: Hive Swarm); Delta Rippers (apex_predator: Apex Pack)
- **Objective**: Build thriving multi-habitat colonies powered by symbiosis pacts and sustainable reef stewardship.
- **Match Length**: 25 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Warm river deltas spill into vibrant coral lagoons and sheltered marshes. Mutualistic species thrive when forging symbiosis pacts, while opportunistic predators weigh cooperation against betrayal.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-08-symbiotic-estuary --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-08-symbiotic-estuary --inspect-obs
```
