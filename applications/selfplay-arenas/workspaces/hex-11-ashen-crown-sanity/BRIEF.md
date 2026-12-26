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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-11-ashen-crown-sanity --workspace .
```
