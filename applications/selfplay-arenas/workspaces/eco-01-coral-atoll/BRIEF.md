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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-01-coral-atoll --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-01-coral-atoll --inspect-obs
```
