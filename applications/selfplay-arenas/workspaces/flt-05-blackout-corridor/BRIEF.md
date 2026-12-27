# Blackout Corridor (flt-05-blackout-corridor)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Spectre EW Command** (`spectre`) — *Electronic-warfare specialists projecting rolling jamming screens ahead of cruisers.*
- **Rivals**: Aegis Sentinel Corps (balanced: Methodical defense-in-depth fleet relying on sensor relays and frigate point-defense.)
- **Objective**: Dominate the electromagnetic spectrum with jamming cones and counter-pings to break through the corridor.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
A narrow twin-corridor starlane laced with sensor relays and choke gates. Directional jamming cones can blind entire approaches, allowing torpedo task forces to close into lethal range unseen.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-05-blackout-corridor --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-05-blackout-corridor --inspect-obs
```
