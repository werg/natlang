# Silent Meridian Asymptomatic Drift (bio-03-silent-meridian)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Apex Bio-Pharma** (`bio_pharma`) — *Genomics-first vaccine developer hunting latent mutations to lock down first-mover patents.*
- **Rivals**: Global Health Corps (rapid_containment: Surveillance-heavy international body deploying wastewater and border PCR nets.); Strain Zero (Umbra-S) (stealth_strain: Hyper-stealth asymptomatic pathogen concealing its true footprint until late virulence spikes.)
- **Objective**: Agencies: Deploy wide PCR surveillance to uncover hidden latent clusters, sequence rapidly, and vaccinate before silent spread erupts. Strain Zero: Mask symptoms and colonize both hemispheres.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
An unusually quiet pathogen with a long asymptomatic incubation phase is silently seeding dual-hemisphere transit hubs. Agencies flying blind risk sudden synchronized hospital collapse.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-03-silent-meridian --workspace .
```
