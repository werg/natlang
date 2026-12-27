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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-06-mire-labyrinth --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-06-mire-labyrinth --inspect-obs
```
