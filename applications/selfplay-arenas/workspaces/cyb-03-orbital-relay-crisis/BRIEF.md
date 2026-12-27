# Orbital Relay Ground Mesh (cyb-03-orbital-relay-crisis)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Orbital Telemetry SOC** (`blue_soc`) — *Deep-packet forensic team sharing verified IOCs with incident responders.*
- **Rivals**: Ground-Station IR (blue_zero_trust: Rapid hardening and service-restoration crew protecting Sat-Uplinks.); Kestrel Cyber Command (balanced: Disciplined state unit combining uplink sabotage with espionage.); Umbra Broker (red_stealth: Quiet third-party intruder harvesting telemetry while rivals trade blows.)
- **Objective**: Blue Coalition: Coordinate SOC detection with IR containment to keep Sat-Uplinks online. Attackers: Seize uplink control and steal orbital tasking data.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
Four satellite ground-station uplinks and their telemetry fabric come under simultaneous pressure from a rival state unit and an opportunistic espionage actor.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-03-orbital-relay-crisis --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-03-orbital-relay-crisis --inspect-obs
```
