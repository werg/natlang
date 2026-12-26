# Arctic Cold-Chain Lifeline (bio-07-arctic-coldchain)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Global Health Corps** (`global_health`) — *Polar epidemiology network tracking remote clinic clusters and coordinating airlift priorities.*
- **Rivals**: Civic Relief Command (rapid_containment: Arctic cold-chain airlift and quarantine specialist protecting thin polar infrastructure.); Strain Zero (Borealis-4) (stealth_strain: Cold-hardy latent pathogen exploiting remote clinics and long-haul polar flights.)
- **Objective**: Agencies: Keep polar air hubs healthy, maintain cold-chain integrity, and immunize sparse clinics before hidden reservoirs rebound. Strain Zero: Hide in remote clinics and leap polar air routes.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Sparse polar research stations, ice-bound ports, and long-haul air corridors link remote clinics to distant BSL-4 facilities. Broken cold chains waste precious vaccine batches unless logistics stay tight.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-07-arctic-coldchain --workspace .
```
