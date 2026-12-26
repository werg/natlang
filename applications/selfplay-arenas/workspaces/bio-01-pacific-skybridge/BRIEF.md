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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-01-pacific-skybridge --workspace .
```
