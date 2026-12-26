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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-09-quadrant-coalition --workspace .
```
