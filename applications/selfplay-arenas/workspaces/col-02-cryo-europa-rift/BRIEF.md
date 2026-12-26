# Cryo-Europa Trench (col-02-cryo-europa-rift)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Frost-Drill Consortium** (`frost_drill`) — *Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.*
- **Rivals**: Glacier Bloom Compact (eco_fortress: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.); Whiteout Salvage Corps (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.); Prism Optics Directorate (balanced: High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.)
- **Objective**: Hold thermal stability through sub-zero blizzards while harvesting deep crystal veins and ancient ice-locked relics.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
Four expeditions descend into a sub-glacial rift beneath kilometer-thick ice. Cryo-blizzards strip thermal reserves mercilessly from poorly powered grids.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-02-cryo-europa-rift --workspace .
```
