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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-12-continental-blackstart-holdout --workspace .
```
