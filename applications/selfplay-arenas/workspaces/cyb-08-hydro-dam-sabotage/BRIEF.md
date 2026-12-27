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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-08-hydro-dam-sabotage --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-08-hydro-dam-sabotage --inspect-obs
```
