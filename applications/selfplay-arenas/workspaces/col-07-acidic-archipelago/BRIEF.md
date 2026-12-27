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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-07-acidic-archipelago --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-07-acidic-archipelago --inspect-obs
```
