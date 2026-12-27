# The Shattered Peninsula (hex-09-shattered-peninsula)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Isthmus Ironclads** (`ironclads`) — *Armored engineers defending narrow stone bottlenecks.*
- **Rivals**: Crimson Fleet (aggressive: Aggressive amphibious raiders flanking across ports.); Verdigris Republic (diplomatic: Calculating coastal republicans seeking alliances to split foes.)
- **Objective**: Break the Blood Isthmus chokepoint and crush rival strongholds while keeping your capital supplied.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Three powers collide across a razor-thin fortified isthmus where a single breach unravels an entire coastline.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-09-shattered-peninsula --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-09-shattered-peninsula --inspect-obs
```
