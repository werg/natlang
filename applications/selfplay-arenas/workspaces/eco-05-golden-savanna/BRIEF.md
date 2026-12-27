# Great Savanna Migration (eco-05-golden-savanna)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Solar Pride** (`mane_pack`) — *Apex Pack*
- **Rivals**: Steppe Grazers (balanced: Symbiotic Grazer); Dust-Cloud Hive (swarm_expand: Hive Swarm); Horizon Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Master seasonal migration across open savanna corridors while balancing foraging and predation.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Sun-drenched savanna corridors link seasonal watering marshes. When drought and wildfire sweep the grass seas, herds and flocks stampede toward wet refuges with apex packs hunting at their flanks.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-05-golden-savanna --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-05-golden-savanna --inspect-obs
```
