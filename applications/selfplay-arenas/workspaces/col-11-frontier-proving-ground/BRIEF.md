# Aurelia Frontier Valley (col-11-frontier-proving-ground)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Pioneer Core Miners** (`pioneer_core`) — *Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.*
- **Rivals**: Terra Nova Guild (eco_fortress: Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.); Vanguard Ray Technocrats (balanced: High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.)
- **Objective**: Out-survey, out-build, and out-score rival colonies on a balanced frontier benchmark.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
A symmetric 16-sector frontier valley with balanced veins, predictable dust-storms, modest wildlife, and a contested central relic vault.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-11-frontier-proving-ground --workspace .
```
