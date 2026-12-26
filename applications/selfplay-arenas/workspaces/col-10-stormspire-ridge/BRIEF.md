# Stormspire Ridge (col-10-stormspire-ridge)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Faraday Grid Technocrats** (`faraday_tech`) — *High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.*
- **Rivals**: Thunder-Shaft Miners (industrial: Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.); Gale Vulture Salvagers (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.); Canopy Shield Guild (eco_fortress: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.)
- **Objective**: Keep power grids online through relentless electromagnetic storms while seizing storm-charged crystal sectors.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
High-altitude crystal spires draw ferocious electromagnetic super-storms every few ticks, shattering any grid without proactive shielding.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-10-stormspire-ridge --workspace .
```
