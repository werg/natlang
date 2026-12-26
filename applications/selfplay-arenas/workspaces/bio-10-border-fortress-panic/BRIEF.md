# Border Fortress Infodemic (bio-10-border-fortress-panic)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Civic Relief Command** (`civic_relief`) — *Border checkpoint commander balancing strict chokepoints with public stabilization.*
- **Rivals**: Apex Bio-Pharma (vaccine_sprint: Vaccine supplier fighting compliance barriers to maximize immunization yield.); Global Health Corps (balanced: Crisis communication and surveillance leader rebuilding trust across panicked corridors.); Strain Zero (Panic-12) (balanced: Opportunistic pathogen weaponizing virulence bursts to break civic compliance.)
- **Objective**: Agencies: Pair surgical border quarantines with proactive public calming to rebuild compliance and deliver doses. Strain Zero: Stoke panic spikes to fracture quarantine compliance.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Public trust starts critically fractured and panic runs hot across 22 hubs. Heavy-handed quarantines without public calming shatter compliance and cripple vaccine uptake.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-10-border-fortress-panic --workspace .
```
