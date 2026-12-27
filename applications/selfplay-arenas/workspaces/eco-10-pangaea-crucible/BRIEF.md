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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-10-pangaea-crucible --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-10-pangaea-crucible --inspect-obs
```
