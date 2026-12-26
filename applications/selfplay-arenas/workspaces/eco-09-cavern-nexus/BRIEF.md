# Hollow Earth Cavern Nexus (eco-09-cavern-nexus)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Grotto Swarm** (`echo_hive`) — *Hive Swarm*
- **Rivals**: Deepfang Ambushers (apex_predator: Venomous Ambushers); Crystal Grazers (balanced: Symbiotic Grazer)
- **Objective**: Seize subterranean choke points and mineral-rich caverns while defending nests from ambushers.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Violent surface weather alternates between freeze, drought, and firestorm, driving rival species deep into a tight nexus of glowing caverns and thermal chimneys where every tunnel is contested.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-09-cavern-nexus --workspace .
```
