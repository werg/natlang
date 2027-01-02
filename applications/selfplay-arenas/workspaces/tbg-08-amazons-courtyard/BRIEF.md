# Obsidian Courtyard Amazons (tbg-08-amazons-courtyard)

- **Engine Family**: Tactical Board Gauntlet (`tactical-board-gauntlet` · Adversarial Combinatorial Board Games & Lookahead Search)
- **Your Faction**: **Crimson Grandmasters** (`crimson_gm`) — *Deep-calculating minimax tacticians hunting forks, forcing lines, and bridge connections.*
- **Rivals**: Ivory Arbiters (alpha_beta_pro: Patient endgame calculators converting structural advantages cleanly across rounds.)
- **Objective**: Partition the board to secure dominant Voronoi territory and trap enemy queens.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: tactician, strategist, endgame_arbiter

## World Lore
A 7x7 blocking arena with three ruined pillars; cutting the courtyard cleanly in half decides the match before tick 16.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-08-amazons-courtyard --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-08-amazons-courtyard --inspect-obs
```
