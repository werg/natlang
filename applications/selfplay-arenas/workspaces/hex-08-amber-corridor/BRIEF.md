# The Amber Silk Corridor (hex-08-amber-corridor)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Amber Guilds** (`amberguild`) — *Wealthy port merchants leveraging gold and treaties.*
- **Rivals**: Dune Lancers (aggressive: Fast desert raiders cutting the central corridor.); Gatekeepers of Kael (fortress: Iron-clad mountain wardens guarding eastern tollgates.); Meridian Realm (balanced: Central river-lords balancing trade, depots, and expansion.)
- **Objective**: Seize the Amber Caravanserai and toll fortresses to dominate continental trade gold and supply routes.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
An elongated trade highway links western ports to eastern mountain vaults, flanked by desert raiders and river courts.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-08-amber-corridor --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-08-amber-corridor --inspect-obs
```
