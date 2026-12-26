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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-09-phantom-reservoir --workspace .
```
