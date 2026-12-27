# Phosphor Sanctum (lab-08-phosphor-sanctum)

- **Engine Family**: Causal Alchemy Lab (`causal-alchemy-lab` · Scientific Discovery & Structural Causal Inference)
- **Your Faction**: **Aether Collegium** (`aether_collegium`) — *Fast-moving empirical syndicate racing for first-discovery patents under noisy lab conditions.*
- **Rivals**: Hermetic Guild (balanced: Methodical experimentalists focused on clean do()-interventions and tight error bounds.); Veritas Fellows (synthesizer_pro: Sharp causal theorists obsessed with unmasking hidden confounders and auditing rival claims.)
- **Objective**: Isolate both confounders, avoid false-patent retractions, and synthesize high-purity phosphor compounds.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: experimentalist, theorist, synthesizer

## World Lore
Nine reagents glow inside a pressurized vault where two heavy confounders dominate observational variance.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world lab-08-phosphor-sanctum --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world lab-08-phosphor-sanctum --inspect-obs
```
