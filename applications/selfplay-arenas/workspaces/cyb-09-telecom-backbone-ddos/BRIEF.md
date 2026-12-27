# National Telecom Backbone Storm (cyb-09-telecom-backbone-ddos)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Carrier Threat Hunt** (`blue_soc`) — *Cuts through high false-positive alert storms with disciplined scanning.*
- **Rivals**: Backbone Recovery Team (balanced: Mitigates volumetric DDoS and restores core routing rings.); StormFlood Collective (red_blitz: Hammers carrier routers with DDoS and worm payloads.); PhantomSignal APT (red_stealth: Slips through noisy telemetry to harvest Auth Vaults and Data Lakes.)
- **Objective**: Blue Coalition: Separate real stealth threats from DDoS noise and maintain carrier uptime. Attackers: Leverage smoke-screen chaos for deep exfiltration.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A carrier ring network experiences massive volumetric DDoS floods and noisy false positives designed to blind SOC analysts while a quiet APT raids subscriber vaults.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-09-telecom-backbone-ddos --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-09-telecom-backbone-ddos --inspect-obs
```
