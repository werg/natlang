# The Ashen Crown Crucible (hex-11-ashen-crown-sanity)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Northwatch** (`northwatch`) — *Balanced northern strategists emphasizing supply and timing.*
- **Rivals**: Eastmarch (aggressive: Aggressive eastern spearheads pushing early for the Crown.); Southhold (fortress: Fortified southern defenders grinding down overextended foes.); Westleague (diplomatic: Diplomatic western statesmen forging strategic flanks.)
- **Objective**: Capture the twin Crown Ruins and build an unbroken supplied empire on a symmetric battlefield.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
A symmetric four-corner continent built around twin Crown Ruins, four fortified approaches, and four river bridges.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-11-ashen-crown-sanity --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-11-ashen-crown-sanity --inspect-obs
```
