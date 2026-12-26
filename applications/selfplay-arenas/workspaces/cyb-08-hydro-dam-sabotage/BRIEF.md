# Hydroelectric Spillway Chokepoint (cyb-08-hydro-dam-sabotage)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Dam OT Defense** (`blue_ir`) — *Fortifies narrow core bridges and guards turbine SCADA above all.*
- **Rivals**: Boreal Sabotage Unit (balanced: Methodical OT adversary exploiting auth vaults to cross air-gap bridges.)
- **Objective**: Blue: Hold the core chokepoint and keep turbine SCADA intact. Red: Punch through the chokepoint and gain persistent OT control.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A high-security hydroelectric dam separates its perimeter IT office from deep turbine SCADA through a narrow pair of core routers under targeted state attack.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-08-hydro-dam-sabotage --workspace .
```
