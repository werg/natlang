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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-11-canary-grid-sanity --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-11-canary-grid-sanity --inspect-obs
```
