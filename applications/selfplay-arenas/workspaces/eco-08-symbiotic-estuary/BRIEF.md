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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-08-symbiotic-estuary --workspace .
```
