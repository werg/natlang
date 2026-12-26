# Whispering Mire Labyrinth (eco-06-mire-labyrinth)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Mire Fang** (`bog_vipers`) — *Venomous Ambushers*
- **Rivals**: Spore Swarm (swarm_expand: Hive Swarm); Fen Walkers (balanced: Symbiotic Grazer); Mistwing Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Exploit persistent pheromones, ambush marshes, and venom traits to control the wetland labyrinth.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Fog-choked marshes and sunken fungal caverns preserve chemical pheromone trails for ticks on end. Stealth, camouflage, and toxic counter-stings rule this treacherous wetland maze.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-06-mire-labyrinth --workspace .
```
