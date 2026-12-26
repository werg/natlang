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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-10-defense-contractor-mesh --workspace .
```
