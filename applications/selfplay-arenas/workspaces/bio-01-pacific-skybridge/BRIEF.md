# Pacific Skybridge Outbreak (bio-01-pacific-skybridge)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Global Health Corps** (`global_health`) — *Multilateral outbreak surveillance and public trust coalition balancing rapid testing with open science.*
- **Rivals**: Apex Bio-Pharma (vaccine_sprint: High-speed BSL-4 genomics and mRNA synthesis consortium competing for patent credit and dose output.); Strain Zero (Aether-9) (balanced: Adaptive airborne respiratory swarm exploiting unmonitored international skybridges.)
- **Objective**: Agencies: Detect latent airport clusters, contain air corridors, synthesize and airlift vaccines before Global Collapse. Strain Zero: Evolve airborne stealth and overwhelm metropolitan hospitals.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
An airborne respiratory strain emerges near trans-Pacific airport relays. Global Health Corps and Apex Bio-Pharma must prevent global collapse while racing for sequencing patents, containment medals, and lives saved.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-01-pacific-skybridge --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-01-pacific-skybridge --inspect-obs
```
