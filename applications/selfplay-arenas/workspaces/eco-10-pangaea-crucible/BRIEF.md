# Pangaea Five-Species Crucible (eco-10-pangaea-crucible)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Pangaea Hive** (`chitin_hive`) — *Hive Swarm*
- **Rivals**: Apex Crimson Pack (apex_predator: Apex Pack); Symbiotic Herd (balanced: Symbiotic Grazer); Venom Shade (apex_predator: Venomous Ambushers); Nomad Wind Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Achieve continental ecological dominion across all seven biomes and five rival species.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
A vast 24-habitat supercontinent spans every biome from coral shores to volcanic peaks and tundra ridges. All five evolutionary archetypes clash across a full six-season planetary cycle.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-10-pangaea-crucible --workspace .
```
