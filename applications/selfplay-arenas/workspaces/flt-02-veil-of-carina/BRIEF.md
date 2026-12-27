# Veil of Carina (flt-02-veil-of-carina)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Auriga Recon Fleet** (`auriga`) — *Aggressive stealth wolfpack using corvette ambushes and frigate picket screens.*
- **Rivals**: Nyx Phantom Flotilla (ew_ambush: Silent-running jamming specialists who blind enemy sensors before torpedo volleys.)
- **Objective**: Hunt enemy ships inside the Carina nebulae using coordinated radar pings and silent ambushes while securing the central relays.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Six dense ionized dust clouds cloak the Carina Archipelago. Passive sensors go nearly blind inside the veil; only disciplined active radar sweeps, stealth corvette hunter-killers, and relay control pierce the fog.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-02-veil-of-carina --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-02-veil-of-carina --inspect-obs
```
