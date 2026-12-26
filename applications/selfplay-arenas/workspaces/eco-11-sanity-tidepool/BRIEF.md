# Twin-Basin Tidepool Sanity Trial (eco-11-sanity-tidepool)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Alpha Swarm** (`alpha_hive`) — *Hive Swarm*
- **Rivals**: Beta Pack (apex_predator: Apex Pack); Gamma Grazers (swarm_expand: Symbiotic Grazer)
- **Objective**: Expand biomass, control symmetric basins, and out-evolve rivals in a balanced calibration world.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
A clean, symmetric 16-habitat archipelago of reefs, marshes, and sheltered caverns designed for crisp calibration of foraging, nesting, migration, and trait evolution.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-11-sanity-tidepool --workspace .
```
