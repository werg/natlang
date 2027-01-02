# Tempo Crucible Hex (tbg-09-hex-tempo-duel)

- **Engine Family**: Tactical Board Gauntlet (`tactical-board-gauntlet` · Adversarial Combinatorial Board Games & Lookahead Search)
- **Your Faction**: **Ivory Arbiters** (`ivory_arbiter`) — *Patient endgame calculators converting structural advantages cleanly across rounds.*
- **Rivals**: Crimson Grandmasters (alpha_beta_pro: Deep-calculating minimax tacticians hunting forks, forcing lines, and bridge connections.)
- **Objective**: Combine shortest-path Hex connection search with precise tactical predictions and nexus locks.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: tactician, strategist, endgame_arbiter

## World Lore
Rich tempo reserves let tacticians lock strategic nexus cells and verify tactical line predictions across a fast 6x6 Hex duel.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-09-hex-tempo-duel --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-09-hex-tempo-duel --inspect-obs
```
