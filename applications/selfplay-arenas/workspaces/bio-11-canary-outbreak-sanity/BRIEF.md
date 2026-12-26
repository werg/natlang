# Canary Metro Containment Trial (bio-11-canary-outbreak-sanity)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Global Health Corps** (`global_health`) — *Balanced benchmark agency integrating surveillance, sequencing, and public calming.*
- **Rivals**: Apex Bio-Pharma (vaccine_sprint: Fast-moving lab coalition focused on vaccine patent leadership.); Strain Zero (Canary-X) (stealth_strain: Adaptive test strain probing surveillance gaps and mutating against early vaccines.)
- **Objective**: Agencies: Uncover hidden latent hubs, sequence and synthesize vaccines, and save lives without global collapse. Strain Zero: Exploit unguarded hubs and evolve resistance.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
A clean, symmetric 18-hub benchmark linking airports, seaports, bio-labs, dense metros, rural clinics, and borders to sanity-check surveillance, vaccine sprints, and pathogen stealth adaptation.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-11-canary-outbreak-sanity --workspace .
```
