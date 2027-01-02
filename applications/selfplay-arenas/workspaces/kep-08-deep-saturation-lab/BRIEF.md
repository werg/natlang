# Deep Saturation Observatory (kep-08-deep-saturation-lab)

- **Engine Family**: Kepler Observatory (`kepler-observatory` · Active Experiment Design & Nonlinear Dynamical-Law Discovery)
- **Your Faction**: **Popper Auditors** (`popper_auditors`) — *Relentless scientific falsifiers hunting adversarial test points that refute rival theories.*
- **Rivals**: Lagrange Fellows (kepler_scientist_pro: Dynamical-systems theorists prioritizing conserved invariants and high-accuracy OOD forecasts.); Kepler Guild (balanced: Methodical active experimentalists calibrating sensors and regressing exact governing equations.)
- **Objective**: Calibrate sensors, sample across dynamic range, and nail both high-amplitude OOD forecasts.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: observer, modeler, falsifier

## World Lore
Steep saturation nonlinearity and high sensor jitter test precision Michaelis-Menten parameter regression.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world kep-08-deep-saturation-lab --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world kep-08-deep-saturation-lab --inspect-obs
```
