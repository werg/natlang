# The Verdant Basin (hex-10-verdant-basin)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Emerald Accord** (`emerald`) — *Coalition builders securing fertile borders via pacts.*
- **Rivals**: Thornwall Keep (fortress: Resolute rim-fortress defenders waiting to strike weakened foes.); Wildhunt Host (aggressive: Furious vanguard warriors sweeping the central groves.); Rivercrown (balanced: Measured basin strategists balancing food, relics, and force.); Dawnspire (balanced: Ambitious southern marshals expanding steadily toward the shrines.)
- **Objective**: Claim the Heart Temple and outer shrines while navigating five-way diplomacy and flash floods.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Five realms pour down from mountain rims into a fertile bowl dotted with ancient shrines and flood-prone brooks.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-10-verdant-basin --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-10-verdant-basin --inspect-obs
```
