# Iron Caldera Proving Belt (col-04-iron-caldera)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Anvil Core Miners** (`anvil_core`) — *Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.*
- **Rivals**: Slag Jackal Salvagers (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.); Terradome Union (balanced: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.); Arc Foundry Technocrats (industrial: High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.)
- **Objective**: Dominate the industrial crater belt, survive tectonic quakes, and out-produce rival expeditions.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
A metal-rich impact caldera shaken by relentless tectonic quakes. Crystal is scarce, turning trade pacts and border raids over high-yield belts into knife-edge contests.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-04-iron-caldera --workspace .
```
