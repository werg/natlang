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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-11-canary-outbreak-sanity --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-11-canary-outbreak-sanity --inspect-obs
```
