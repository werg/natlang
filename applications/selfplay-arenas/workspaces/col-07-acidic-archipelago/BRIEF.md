# Sulfur Acidic Plateaus (col-07-acidic-archipelago)

- **Engine Family**: Colony Frontier (`colony-frontier` · Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding)
- **Your Faction**: **Alkali Bloom Guild** (`alkali_bloom`) — *Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.*
- **Rivals**: Vent Forger Miners (industrial: Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.); Acid Corsair Salvagers (raider: Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.)
- **Objective**: Maintain shielded habitats and thriving trade or dominance across corrosive frontier plateaus.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: foreman, defense_ai, surveyor

## World Lore
High plateaus rising above sulfuric seas yield rich geothermal vents and titanium seams, but corrosive acid squalls eat unshielded domes.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-07-acidic-archipelago --workspace .
```
