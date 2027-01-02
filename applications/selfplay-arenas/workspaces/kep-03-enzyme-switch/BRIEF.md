# Michaelis Threshold Reactor (kep-03-enzyme-switch)

- **Engine Family**: Kepler Observatory (`kepler-observatory` · Active Experiment Design & Nonlinear Dynamical-Law Discovery)
- **Your Faction**: **Tycho Array** (`tycho_array`) — *High-volume observational astronomers mapping broad initial conditions across phase space.*
- **Rivals**: Kepler Guild (kepler_scientist_pro: Methodical active experimentalists calibrating sensors and regressing exact governing equations.); Popper Auditors (balanced: Relentless scientific falsifiers hunting adversarial test points that refute rival theories.)
- **Objective**: Probe both low and high regimes to fit the exact Michaelis-Menten half-saturation constant and max rate.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: observer, modeler, falsifier

## World Lore
A saturating biochemical feedback switch looks linear at low concentration and flatlines at high concentration—deceiving narrow probes.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world kep-03-enzyme-switch --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world kep-03-enzyme-switch --inspect-obs
```
