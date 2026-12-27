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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-03-silent-meridian --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-03-silent-meridian --inspect-obs
```
