# The Honeypot Labyrinth (cyb-05-honeypot-labyrinth)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Deception Ops SOC** (`blue_soc`) — *Masters of active cyber-deception, trap placement, and threat hunting.*
- **Rivals**: Mirage Fox APT (red_stealth: Cautious intrusion team inspecting anomalies before committing exploits.); IronJaw Crew (red_blitz: Impatient smash-and-grab crew prone to tripping clever traps if unguided.)
- **Objective**: Blue: Lure attackers into decoys, correlate counter-intel, and eradicate exposed footholds. Attackers: Discern real crown jewels from traps.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A deception-hardened research enclave weaves four high-fidelity decoy vaults and fake data lakes throughout its internal segments to trap intrusive actors.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-05-honeypot-labyrinth --workspace .
```
