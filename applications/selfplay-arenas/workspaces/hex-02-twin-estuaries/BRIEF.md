# Twin Estuaries of Vael (hex-02-twin-estuaries)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Tidal Compact** (`tidal`) — *Maritime negotiators leveraging port relays and mutual pacts.*
- **Rivals**: Bridgebreakers (aggressive: Shock engineers eager to storm crossings before fortresses rise.); Saltmarsh Barony (fortress: Tenacious marsh lords who turn every bridgehead into a killzone.); Golden Estuary (balanced: Balanced river-princes combining trade wealth with disciplined levies.)
- **Objective**: Dominate the river crossings and coastal ports to control trade gold and choke rival supply chains.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Navigable river estuaries split the rich delta into fortified pockets linked by narrow bridges and monsoon-swept ports.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-02-twin-estuaries --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-02-twin-estuaries --inspect-obs
```
