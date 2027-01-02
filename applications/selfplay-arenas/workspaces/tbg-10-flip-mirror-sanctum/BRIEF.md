# Mirror Sanctum Reversi (tbg-10-flip-mirror-sanctum)

- **Engine Family**: Tactical Board Gauntlet (`tactical-board-gauntlet` · Adversarial Combinatorial Board Games & Lookahead Search)
- **Your Faction**: **Crimson Grandmasters** (`crimson_gm`) — *Deep-calculating minimax tacticians hunting forks, forcing lines, and bridge connections.*
- **Rivals**: Azure Positionalists (alpha_beta_pro: Disciplined board-control specialists prioritizing center nexus tiles, mobility, and Voronoi space.)
- **Objective**: Maintain mobility and secure corner + nexus squares via 2-ply minimax lookahead.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: tactician, strategist, endgame_arbiter

## World Lore
Clean 6x6 classic flip topology with bonus nexus squares punishing greedy 1-ply disc grabbing that opens corners.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-10-flip-mirror-sanctum --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-10-flip-mirror-sanctum --inspect-obs
```
