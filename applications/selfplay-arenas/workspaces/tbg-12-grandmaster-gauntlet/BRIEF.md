# Grandmaster Gauntlet (tbg-12-grandmaster-gauntlet)

- **Engine Family**: Tactical Board Gauntlet (`tactical-board-gauntlet` · Adversarial Combinatorial Board Games & Lookahead Search)
- **Your Faction**: **Crimson Grandmasters** (`crimson_gm`) — *Deep-calculating minimax tacticians hunting forks, forcing lines, and bridge connections.*
- **Rivals**: Obsidian Blitz (alpha_beta_pro: Sharp tactical opportunists combining tempo surges with aggressive counter-threats.)
- **Objective**: Generalize 2-ply search and endgame evaluation to an unseen Breakthrough topology.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: tactician, strategist, endgame_arbiter

## World Lore
An unseen 7x7 Breakthrough citadel with asymmetric obstacles and high-stakes tempo nexus squares testing true lookahead generalization.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-12-grandmaster-gauntlet --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-12-grandmaster-gauntlet --inspect-obs
```
