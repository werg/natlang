# Quicksilver Lattice (lab-07-quicksilver-lattice)

- **Engine Family**: Causal Alchemy Lab (`causal-alchemy-lab` · Scientific Discovery & Structural Causal Inference)
- **Your Faction**: **Hermetic Guild** (`hermetic_guild`) — *Methodical experimentalists focused on clean do()-interventions and tight error bounds.*
- **Rivals**: Veritas Fellows (experimentalist_rush: Sharp causal theorists obsessed with unmasking hidden confounders and auditing rival claims.); Crucible Order (synthesizer_pro: Applied alchemical synthesizers chasing nonlinear catalytic recipes and high-yield compounds.); Aether Collegium (balanced: Fast-moving empirical syndicate racing for first-discovery patents under noisy lab conditions.)
- **Objective**: Disentangle cancelling pathways via targeted interventions and claim high-value patents first.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: experimentalist, theorist, synthesizer

## World Lore
Nine reagents form a wide branching DAG with competing positive and negative pathways that partially cancel in observational data.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world lab-07-quicksilver-lattice --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world lab-07-quicksilver-lattice --inspect-obs
```
