# Phantom Reservoir Escape (bio-09-phantom-reservoir)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Strain Zero (Mirage-0)** (`strain_zero`) — *Master of asymptomatic concealment escaping rural basins into global hubs.*
- **Rivals**: Global Health Corps (balanced: Rural surveillance coalition deploying mobile PCR teams across river basins.); Apex Bio-Pharma (vaccine_sprint: Genomics task force racing to stay ahead of equatorial mutations.); Civic Relief Command (rapid_containment: Highland border lockdown and emergency airlift command.)
- **Objective**: Strain Zero: Expand unseen from rural reservoirs into major metros, evade vaccines with resistance, and force collapse. Agencies: Sweep clinics, share genomes, and snuff reservoirs.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Hidden inside unmonitored equatorial rural clinics, Strain Zero faces a three-agency task force. Only disciplined stealth, targeted transit seeding, and timed virulence spikes can break the containment ring.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-09-phantom-reservoir --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-09-phantom-reservoir --inspect-obs
```
