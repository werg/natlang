# Canary Microgrid Calibration (cyb-11-canary-grid-sanity)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Canary SOC** (`blue_soc`) — *Balanced cyber-defense squad safeguarding the canary microgrid.*
- **Rivals**: Redline Intruder (balanced: Adaptive red-team operator probing microgrid defenses.)
- **Objective**: Blue: Maintain grid integrity, catch intrusions, and defend data. Red: Discover topology, bypass decoys, and exfiltrate high-value data.
- **Match Length**: 16 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A clean 16-node diamond microgrid featuring balanced perimeter gateways, core routers, one honeypot decoy, auth vaults, SCADA units, and data lakes for diagnostic evaluation.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-11-canary-grid-sanity --workspace .
```
