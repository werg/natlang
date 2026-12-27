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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-11-sanity-tidepool --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-11-sanity-tidepool --inspect-obs
```
