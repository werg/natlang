# Metro Power Grid Blackout (cyb-01-metro-power-grid)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Metro Grid SOC** (`blue_soc`) — *Vigilant utility SOC defending substation telemetry and power dispatch.*
- **Rivals**: VoltLock Syndicate (red_blitz: Aggressive extortion crew deploying self-propagating worms and DDoS bursts.)
- **Objective**: Blue: Preserve SCADA uptime, purge worms, and contain breaches. Red: Spread ransomware across SCADA and exfiltrate billing archives.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A metropolitan utility grid linking substation SCADA controllers to billing data lakes is targeted by a fast-moving ransomware syndicate attempting to trigger rolling blackouts.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-01-metro-power-grid --workspace .
```
