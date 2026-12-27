# Automated Port Terminal Lockdown (cyb-06-maritime-port-lockdown)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Harbor Watch SOC** (`blue_soc`) — *Monitors pier gateways and flags early lateral movement.*
- **Rivals**: Pier Automation IR (balanced: Protects OT crane controllers and restores DDoS-hit routers.); SirenAnchor Syndicate (red_blitz: Targets industrial throughput with combined DDoS and worm payloads.)
- **Objective**: Blue Coalition: Divide sector defense across both piers to keep cargo cranes online. Red: Paralyze SCADA cranes and drain customs data lakes.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
Twin automated container piers controlled by crane SCADA clusters and customs manifests face coordinated ransomware disruption across both harbor enclaves.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-06-maritime-port-lockdown --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-06-maritime-port-lockdown --inspect-obs
```
