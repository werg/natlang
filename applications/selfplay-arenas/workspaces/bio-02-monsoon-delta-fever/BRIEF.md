# Monsoon Delta Waterborne Crisis (bio-02-monsoon-delta-fever)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Civic Relief Command** (`civic_relief`) — *Emergency logistics and quarantine command specializing in cold-chain airlifts and rapid containment.*
- **Rivals**: Global Health Corps (balanced: Epidemiological surveillance network monitoring rural delta clinics and calming civic panic.); Apex Bio-Pharma (vaccine_sprint: Commercial bio-lab network rushing waterborne vaccine synthesis for high-density ports.); Strain Zero (Hydra-V) (balanced: Waterborne delta swarm spreading through maritime freight corridors and unmonitored clinics.)
- **Objective**: Agencies: Stabilize cold chains, quarantine infected seaports, calm panicked delta towns, and airlift doses. Strain Zero: Saturate sea corridors and exploit rural clinic blind spots.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Flooded seaports and fragile rural clinics across a monsoon delta face a fast-mutating waterborne hemorrhagic pathogen while cold-chain infrastructure buckles under rising panic.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-02-monsoon-delta-fever --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-02-monsoon-delta-fever --inspect-obs
```
