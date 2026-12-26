# Great Savanna Migration (eco-05-golden-savanna)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Solar Pride** (`mane_pack`) — *Apex Pack*
- **Rivals**: Steppe Grazers (balanced: Symbiotic Grazer); Dust-Cloud Hive (swarm_expand: Hive Swarm); Horizon Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Master seasonal migration across open savanna corridors while balancing foraging and predation.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Sun-drenched savanna corridors link seasonal watering marshes. When drought and wildfire sweep the grass seas, herds and flocks stampede toward wet refuges with apex packs hunting at their flanks.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-05-golden-savanna --workspace .
```
