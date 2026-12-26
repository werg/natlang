# Obsidian Vent Caldera (eco-04-abyssal-caldera)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Basalt Chitin** (`slag_hive`) — *Hive Swarm*
- **Rivals**: Caldera Hounds (apex_predator: Apex Pack); Fume Serpents (balanced: Venomous Ambushers); Tube-Worm Colony (adaptive_migrator: Symbiotic Grazer)
- **Objective**: Harvest dense volcanic mutagens to unlock top-tier traits and dominate the caldera rim.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
A ring of searing volcanic chimneys and mutagen-soaked caverns accelerates evolutionary adaptation. Thermal radiation scorches unarmored broods, turning the caldera into a rapid genetic arms race.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-04-abyssal-caldera --workspace .
```
