# Amazons Labyrinth (tbg-04-amazons-labyrinth)

- **Engine Family**: Tactical Board Gauntlet (`tactical-board-gauntlet` · Adversarial Combinatorial Board Games & Lookahead Search)
- **Your Faction**: **Ivory Arbiters** (`ivory_arbiter`) — *Patient endgame calculators converting structural advantages cleanly across rounds.*
- **Rivals**: Crimson Grandmasters (alpha_beta_pro: Deep-calculating minimax tacticians hunting forks, forcing lines, and bridge connections.)
- **Objective**: Maximize Voronoi reachable territory and seal opponent pieces through coordinated movement and blocking arrows.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: tactician, strategist, endgame_arbiter

## World Lore
Twin royal scouts glide across a 6x6 courtyard firing permanent obsidian arrows to wall off territory and seal rival queens inside dead pockets.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-04-amazons-labyrinth --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-04-amazons-labyrinth --inspect-obs
```
