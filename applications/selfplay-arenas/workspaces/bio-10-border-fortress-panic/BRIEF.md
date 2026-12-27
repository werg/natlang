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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-10-border-fortress-panic --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-10-border-fortress-panic --inspect-obs
```
