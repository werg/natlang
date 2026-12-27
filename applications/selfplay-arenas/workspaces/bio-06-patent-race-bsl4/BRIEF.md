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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-06-patent-race-bsl4 --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-06-patent-race-bsl4 --inspect-obs
```
