# Kepler Ashfall Basin (col-01-kepler-ashfall)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Iron Bore Syndicate** (`iron_bore`) — *Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.*
- **Rivals**: Verdant Arc Guild (eco_fortress: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.); Helios Array Collective (balanced: High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.)
- **Objective**: Establish a self-sustaining colony, outlast ash-storms, and lead in prosperity, relics, and sector control.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
A volcanically hyperactive super-Earth where geothermal vents pour free power, but choking silicate ash-storms starve unshielded biodomes of oxygen.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-01-kepler-ashfall --workspace .
```
