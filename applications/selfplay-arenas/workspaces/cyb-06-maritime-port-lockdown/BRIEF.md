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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-06-maritime-port-lockdown --workspace .
```
