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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-03-abyssal-mycelium --workspace .
```
