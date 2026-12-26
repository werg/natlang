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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-04-strain-zero-awakening --workspace .
```
