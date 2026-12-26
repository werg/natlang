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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-08-archipelago-quarantine --workspace .
```
