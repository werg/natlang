# Megalopolis Triage Cascade (bio-05-megalopolis-triage)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Civic Relief Command** (`civic_relief`) — *Metropolitan triage and quarantine force racing to avert ICU collapse across six megacities.*
- **Rivals**: Global Health Corps (balanced: Public-trust and genomic sharing coalition dampening panic spirals.); Apex Bio-Pharma (vaccine_sprint: High-throughput vaccine producer scaling doses for megacity rings.); Strain Zero (Citadel-K) (balanced: High-virulence urban pathogen pushing ICU saturation past breaking point.)
- **Objective**: Agencies: Prevent metro ICU overflow via rapid containment, calming briefings, and targeted dose airlifts while outscoring rivals. Strain Zero: Spike virulence inside dense metros.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Six tightly coupled megacities share razor-thin ICU headroom. A virulent outbreak threatens simultaneous hospital overflow and public panic spirals unless agencies coordinate relief and vaccination.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-05-megalopolis-triage --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-05-megalopolis-triage --inspect-obs
```
