# Strain Zero: Continental Rail Breakout (bio-04-strain-zero-awakening)

- **Engine Family**: Bio-Lab Crisis (`bio-lab-crisis` · Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms)
- **Your Faction**: **Strain Zero (Vespera-X)** (`strain_zero`) — *Autonomous mutating swarm coordinating rail-border seeding, symptom suppression, and antiviral escape.*
- **Rivals**: Global Health Corps (balanced: Coordinated surveillance and sequencing authority hunting continental rail clusters.); Civic Relief Command (rapid_containment: Hardline border-quarantine and cold-chain airlift command defending dense heartland metros.)
- **Objective**: Strain Zero: Evolve stealth and resistance, seed unguarded rail borders, and trigger hospital overflow collapse. Agencies: Lock down borders, sequence, and eradicate the breakout.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: epidemiologist, field_medic, logistics_chief, strain_architect

## World Lore
Operating from unguarded continental border checkpoints, Strain Zero must out-evolve two competing bio-defense agencies across an 18-hub rail and air grid before vaccines seal off the continent.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-04-strain-zero-awakening --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-04-strain-zero-awakening --inspect-obs
```
