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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-05-helios-dustbowl --workspace .
```
