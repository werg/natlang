# Obsidian Vault Labyrinth (col-06-obsidian-tunnels)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Basalt Pick Miners** (`basalt_pick`) — *Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.*
- **Rivals**: Vault Wolf Salvagers (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.); Quartz Synod (balanced: High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.); Lichen Ward Terraforming (eco_fortress: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.)
- **Objective**: Fortify key tunnel chokepoints with turrets and reactors while extracting deep-core crystal and relics.
- **Match Length**: 38 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
Twenty-two interlocked magma tubes form tight subterranean chokepoints guarding pristine crystal vaults and seismic fault lines.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-06-obsidian-tunnels --workspace .
```
