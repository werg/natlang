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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-03-orbital-relay-crisis --workspace .
```
