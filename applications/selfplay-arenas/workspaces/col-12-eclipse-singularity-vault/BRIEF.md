# Eclipse Singularity Vault (col-12-eclipse-singularity-vault)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Umbral Drill Syndicate** (`umbral_drills`) — *Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.*
- **Rivals**: Solstice Bloom Guild (eco_fortress: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.); Eclipse Reaper Salvagers (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.); Zenith Beacon Technocrats (balanced: High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.)
- **Objective**: Survive extreme eclipse cycles, adapt to asymmetric frontier resources, and secure the highest combined expedition rating.
- **Match Length**: 40 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
A perilous 24-sector subterranean vault on a rogue moon locked in periodic stellar eclipse: crushing freezes, void-chitin swarms, asymmetric scarce veins, and priceless relics.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-12-eclipse-singularity-vault --workspace .
```
