# The Singularity Ring (flt-07-singularity-ring)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Hyperion Starfleet** (`hyperion`) — *Disciplined carrier fleet advancing step-by-step with tanker replenishment.*
- **Rivals**: Kronos Ironclads (balanced: Heavy cruisers anchoring defensive gravity wells and contesting the fuel core.); Lyra Freebooters (wolfpack: Low-fuel-burn stealth corvettes slipping between gravity wells to raid enemy oilers.)
- **Objective**: Manage fuel reserves across high-gravity wells, control the central fuel nexus, and sink stalled rivals.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Six brutal gravity wells encircle a rich central deuterium collector. Jumping out of a gravity well burns steep extra fuel—fleets without tanker discipline quickly stall adrift in the ring.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-07-singularity-ring --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-07-singularity-ring --inspect-obs
```
