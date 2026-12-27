# Quadrant Coalition Crisis (flt-09-quadrant-coalition)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Boreal Union** (`boreal`) — *Coalition builders securing northwest gates and sharing sensor grids.*
- **Rivals**: Zenith Hegemony (carrier_doctrine: Carrier-centric armada pushing for the central nexus.); Drake Free Fleet (wolfpack: Fast wolfpack raiders flanking through outer nebula smuggling lanes.); Cygnus Signal Corps (ew_ambush: EW jamming tacticians controlling southeast sensor relays.)
- **Objective**: Form smart tactical coalitions, secure quadrant gates and depots, and emerge as the dominant galactic power.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Four corner powers vie for the Central Jump Nexus across 20 orbital sectors. Diplomatic coalitions share sensor tracks across vast distances, creating dynamic 2v2 and 3v1 balances of power.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-09-quadrant-coalition --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-09-quadrant-coalition --inspect-obs
```
