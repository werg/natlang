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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-12-global-nexus-holdout --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-12-global-nexus-holdout --inspect-obs
```
