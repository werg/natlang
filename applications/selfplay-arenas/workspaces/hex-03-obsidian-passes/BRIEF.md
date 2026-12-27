# The Obsidian Passes (hex-03-obsidian-passes)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Basalt Citadels** (`basalt`) — *Unshakeable stone wardens who fortify every pass.*
- **Rivals**: Frostfang Clans (aggressive: Fierce highlanders launching sudden ridge assaults.); Amber Conclave (balanced: Calculating alchemist-generals balancing iron output and timing.)
- **Objective**: Claim the obsidian fortresses and caldera vaults while starving opposing mountain garrisons.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Three alpine powers lock horns over iron-rich volcanic passes and ancient caldera vaults where attrition kills careless armies.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-03-obsidian-passes --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-03-obsidian-passes --inspect-obs
```
