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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-09-cavern-nexus --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-09-cavern-nexus --inspect-obs
```
