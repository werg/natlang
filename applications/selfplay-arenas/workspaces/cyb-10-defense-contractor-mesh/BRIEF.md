# Aerospace Federated Research Mesh (cyb-10-defense-contractor-mesh)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **AeroGuard SOC** (`blue_soc`) — *Coordinates multi-enclave threat hunting and deception sensors.*
- **Rivals**: Enclave Containment IR (balanced: Rapidly patches exposed bridges and purges deep persistence.); CobaltQuill APT (red_stealth: Precision espionage team hunting aerospace blueprints.); Helios Special Unit (balanced: Hybrid operator mixing uplink disruption with credential theft.)
- **Objective**: Blue Coalition: Defend a wide multi-enclave perimeter with honeypots and coordinated triage. Attackers: Penetrate federated enclaves and exfiltrate blueprints.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A sprawling 28-node federated research network spans propulsion data lakes, auth federations, and sat-uplink testbeds coveted by rival intelligence services.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-10-defense-contractor-mesh --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-10-defense-contractor-mesh --inspect-obs
```
