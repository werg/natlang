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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-04-abyssal-caldera --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-04-abyssal-caldera --inspect-obs
```
