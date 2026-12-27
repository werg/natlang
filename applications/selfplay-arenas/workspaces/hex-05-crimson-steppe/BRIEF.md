# The Crimson Steppe (hex-05-crimson-steppe)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Sunrider Khanate** (`sunrider`) — *Swift steppe conquerors thriving on momentum and shock.*
- **Rivals**: Steppe Caravaners (diplomatic: Shrewd pact-brokers trading security for border expansion.); Dustwall Garrison (fortress: Disciplined frontier engineers anchoring the steppe with redoubts.); Ochre Banner (balanced: Pragmatic horse-lords balancing depots and rapid thrusts.)
- **Objective**: Conquer open steppe territories, crush rival armies in the field, and protect your own caravan lines.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Vast windswept grasslands offer few walls and fragile supply lines, rewarding decisive maneuvers and rapid encirclement.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-05-crimson-steppe --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-05-crimson-steppe --inspect-obs
```
