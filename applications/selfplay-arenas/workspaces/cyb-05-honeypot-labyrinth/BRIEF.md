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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-05-honeypot-labyrinth --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-05-honeypot-labyrinth --inspect-obs
```
