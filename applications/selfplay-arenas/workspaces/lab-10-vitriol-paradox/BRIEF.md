# Vitriol Paradox (lab-10-vitriol-paradox)

- **Engine Family**: Causal Alchemy Lab (`causal-alchemy-lab` · Scientific Discovery & Structural Causal Inference)
- **Your Faction**: **Veritas Fellows** (`veritas_fellows`) — *Sharp causal theorists obsessed with unmasking hidden confounders and auditing rival claims.*
- **Rivals**: Crucible Order (synthesizer_pro: Applied alchemical synthesizers chasing nonlinear catalytic recipes and high-yield compounds.); Aether Collegium (experimentalist_rush: Fast-moving empirical syndicate racing for first-discovery patents under noisy lab conditions.)
- **Objective**: Uncover true negative causal edges masked by positive confounding and synthesize target elixirs.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: experimentalist, theorist, synthesizer

## World Lore
Simpson-like sign reversal plagues observational logs: a strong hidden confounder makes an inhibitory reagent look strongly positive.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world lab-10-vitriol-paradox --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world lab-10-vitriol-paradox --inspect-obs
```
