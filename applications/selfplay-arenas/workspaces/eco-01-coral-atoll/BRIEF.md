# Sunken Coral Archipelago (eco-01-coral-atoll)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Atoll Hive** (`reef_colony`) — *Hive Swarm*
- **Rivals**: Tidal Grazers (balanced: Symbiotic Grazer); Reef Vipers (apex_predator: Venomous Ambushers)
- **Objective**: Dominate reef biomass and capture nutrient-rich volcanic vents through balanced foraging, nests, and symbiosis.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
A ring of sunlit coral reefs and tidal marshes encircles submerged volcanic vents. Lush seasonal blooms fuel rapid reef colonies before scorching droughts force fierce competition for deep thermal pools.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-01-coral-atoll --workspace .
```
