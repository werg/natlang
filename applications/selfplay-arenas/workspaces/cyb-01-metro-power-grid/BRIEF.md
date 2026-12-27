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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-01-metro-power-grid --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-01-metro-power-grid --inspect-obs
```
