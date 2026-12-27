# Ghost Armada (flt-08-ghost-armada)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Wraith Flotilla** (`wraith`) — *Silent hunter-killer wolfpacks executing synchronized torpedo strikes.*
- **Rivals**: Mirage Collective (ew_ambush: Jamming specialists masking cruisers inside nebula corridors.); Umbra Watch (balanced: Disciplined pickets holding sensor relays to unmask stealth raiders.)
- **Objective**: Outfox rival stealth squadrons with timed pings, ambush torpedoes, and jamming retreats.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Three stealth flotillas stalk each other across twin nebula belts. Every active radar ping exposes hidden hunters—while painting a target on the pinging ship.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-08-ghost-armada --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-08-ghost-armada --inspect-obs
```
