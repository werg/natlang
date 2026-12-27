# Helios Terminator Expanse (col-05-helios-dustbowl)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Sun-Spear Technocrats** (`sun_spear`) — *High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.*
- **Rivals**: Dust Baron Salvagers (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.); Oasis Seed Guild (eco_fortress: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.)
- **Objective**: Survey the frontier swiftly, shield against ion storms, and lead in relic recovery and prosperity.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
Straddling the twilight band of a tidally locked desert world, colonies race to survey ancient obelisks before ion storms fry exposed power grids.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-05-helios-dustbowl --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-05-helios-dustbowl --inspect-obs
```
