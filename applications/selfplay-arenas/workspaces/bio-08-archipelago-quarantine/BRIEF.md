# Archipelago Maritime Quarantine (bio-08-archipelago-quarantine)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Global Health Corps** (`global_health`) — *Archipelago sentinel network sweeping seaports and sharing genomic alerts.*
- **Rivals**: Apex Bio-Pharma (vaccine_sprint: Island bio-lab consortium pushing rapid dual-vector vaccine synthesis.); Civic Relief Command (rapid_containment: Maritime quarantine and airlift fleet isolating outbreak islands decisively.); Strain Zero (Pelagic-7) (balanced: Amphibious sea-and-air pathogen island-hopping around quarantine lines.)
- **Objective**: Agencies: Use surgical port/airport quarantines and surveillance to wall off infected islands while competing for medals and lives saved. Strain Zero: Jump sea lanes to unguarded islands.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Twenty-two island hubs connected by busy shipping lanes and regional air bridges present clean chokepoints—if agencies spot outbreaks before they cross to the central island metros.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-08-archipelago-quarantine --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-08-archipelago-quarantine --inspect-obs
```
