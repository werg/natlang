# Orbital Drydock Siege (flt-06-drydock-siege)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Vulcan Foundry Fleet** (`vulcan`) — *Industrial war machine emphasizing shipyard capture, hull repair, and steady fleet expansion.*
- **Rivals**: Titan Forge Armada (carrier_doctrine: Capital-ship builders aiming to dominate drydocks with carriers and heavy escorts.)
- **Objective**: Capture neutral shipyards, build fresh warships, repair damaged hulls, and sustain your armada with tanker logistics.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Two industrial powers race to claim two derelict mid-sector Orbital Shipyards. High alloy reserves enable rapid warship construction and drydock repairs for whichever fleet secures fuel and shipyards.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-06-drydock-siege --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-06-drydock-siege --inspect-obs
```
