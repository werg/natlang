# Global Nexus Pandemic Finale (bio-12-global-nexus-holdout)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Global Health Corps** (`global_health`) — *Global surveillance and open-science coordinator defending all four world regions.*
- **Rivals**: Apex Bio-Pharma (vaccine_sprint: Global BSL-4 consortium driving multi-generation vaccine sprints against antigenic drift.); Civic Relief Command (rapid_containment: Rapid quarantine and strategic airlift force shielding megacities from ICU collapse.); Strain Zero (Omega-Prime) (stealth_strain: Apex multi-vector swarm combining stealth seeding, antiviral escape, and synchronized virulence surges.)
- **Objective**: Agencies: Prevent Global Collapse across 24 hubs through coordinated detection, open genome relays, and massive vaccine airlifts while contesting top agency honors. Strain Zero: Collapse the global network.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
All 24 global transport nexuses, four BSL-4 labs, six megacities, and tri-modal corridors collide in a full-scale pandemic stress test pitting three rival agencies against an apex mutating swarm.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-12-global-nexus-holdout --workspace .
```
