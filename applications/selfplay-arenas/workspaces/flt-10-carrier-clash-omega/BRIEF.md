# Carrier Clash at Omega Reach (flt-10-carrier-clash-omega)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Valkyrie Strike Group** (`valkyrie`) — *Disciplined carrier battlegroup fighting behind interlocking point-defense screens.*
- **Rivals**: Leviathan Armada (balanced: Combined-arms capital fleet pairing carrier strike power with flanking corvettes.)
- **Objective**: Protect your Fleet Carrier with frigate escorts, focus torpedo salvos to sink enemy capitals, and control Omega gates.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Full battle groups led by twin Fleet Carriers clash across Omega Reach. Heavy torpedo broadsides can obliterate unescorted capitals—frigate point-defense umbrellas and tanker replenishment decide capital survival.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-10-carrier-clash-omega --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-10-carrier-clash-omega --inspect-obs
```
