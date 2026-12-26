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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-09-telecom-backbone-ddos --workspace .
```
