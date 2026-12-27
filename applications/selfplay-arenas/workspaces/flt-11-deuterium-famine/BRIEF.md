# Deuterium Famine (flt-11-deuterium-famine)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Nomad Oiler Guild** (`nomads`) — *Fuel-thrifty logisticians prioritizing tankers, jump gates, and depot defense.*
- **Rivals**: Vulture Interdictors (wolfpack: Low-burn stealth corvettes hunting enemy tankers across barren lanes.); Bastion Reserve (ew_ambush: Cautious defensive armada trapping fuel-desperate foes with jamming cones.)
- **Objective**: Seize scarce Fuel Depots, run uninterrupted tanker supply chains, and prey on fuel-starved enemy ships.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
A vast 20-sector frontier gripped by fuel scarcity. All warships start at 55% fuel and only three contested deuterium wells exist. Fleets that burn fuel recklessly drift helplessly in deep space.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-11-deuterium-famine --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-11-deuterium-famine --inspect-obs
```
