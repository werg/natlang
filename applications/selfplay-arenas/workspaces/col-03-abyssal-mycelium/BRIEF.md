# Abyssal Mycelium Caverns (col-03-abyssal-mycelium)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Spore-Shapers Guild** (`spore_shapers`) — *Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.*
- **Rivals**: Chitin Reaver Wing (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.); Lumen Grid Technocrats (balanced: High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.)
- **Objective**: Exploit abundant biomass, purge or outlast fungal swarms, and claim buried precursor relics.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
Bioluminescent subterranean caves choke with rich alien biomass and buried precursor vaults, defended by aggressive fungal swarms and toxic spore tides.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-03-abyssal-mycelium --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-03-abyssal-mycelium --inspect-obs
```
