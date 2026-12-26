# BSL-4 Antigenic Patent Race (bio-06-patent-race-bsl4)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Apex Bio-Pharma** (`bio_pharma`) — *Aggressive research pioneer chasing sequencing breakthroughs and updated vaccine formulations.*
- **Rivals**: Global Health Corps (balanced: Open-genome advocate earning public trust and co-authorship credit through rapid data sharing.); Civic Relief Command (rapid_containment: Field logistics command turning lab batches into containment medals on the ground.); Strain Zero (Chimera-R) (vaccine_sprint: Antigenic-escape specialist constantly mutating drug resistance to invalidate vaccines.)
- **Objective**: Agencies: Out-sequence antigenic drift, weigh genome sharing against patent lead, and deliver updated vaccine batches. Strain Zero: Spam drug resistance to obsolete agency vaccines.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Three bio-defense agencies cluster around a triangle of elite BSL-4 laboratories facing a rapidly mutating drug-resistant strain. Hoarding genomes yields patents, but failing to share risks Global Collapse.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-06-patent-race-bsl4 --workspace .
```
