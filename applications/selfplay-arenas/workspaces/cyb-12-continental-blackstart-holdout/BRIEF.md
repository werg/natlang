# Continental Blackstart Convergence (cyb-12-continental-blackstart-holdout)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Continental Threat SOC** (`blue_soc`) — *High-discipline coalition SOC hunting APTs and deploying deception.*
- **Rivals**: Blackstart Recovery IR (balanced: Keeps SCADA turbines and Sat-Uplinks online under heavy assault.); SilentMeridian APT (red_stealth: Deep-cover espionage actor targeting vaults and data lakes.); BlackoutCartel (red_blitz: High-impact worm and DDoS crew seeking grid collapse.); Vanguard Signal Corps (balanced: Opportunistic state actor contesting uplinks and routers.)
- **Objective**: Blue Coalition: Prevent cascading continental blackout and data theft under tri-actor assault. Attackers: Dominate control, disruption, and exfiltration.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
During a continental grid blackstart test, energy SCADA, satellite dispatch, and clearinghouse vaults converge onto a 26-node backbone assailed by three distinct threat actors.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-12-continental-blackstart-holdout --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-12-continental-blackstart-holdout --inspect-obs
```
