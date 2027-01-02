# High-Altitude Sprint (drn-09-high-altitude-sprint)

- **Engine Family**: Drone Swarm Control (`drone-swarm-control` · Continuous 2D Kinematics, State Estimation & Pursuit-Evasion Control)
- **Your Faction**: **Stratos Swarm** (`stratos_swarm`) — *High-tempo pursuit interceptors combining lidar locks with aggressive target tagging.*
- **Rivals**: Vector Wing (kalman_intercept_pro: Precision optimal-control pilots computing wind-compensated lead-intercept curves.); Gale Riders (balanced: Fuel-frugal atmospheric flyers exploiting wind drift and carrier pit stops.)
- **Objective**: Score rapid early captures via exact 2D intercept velocity matching.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: flight_controller, kalman_tracker, intercept_lead

## World Lore
Short 22-tick mission with high-value fast beacons demands immediate optimal lead-intercept from tick 0.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-09-high-altitude-sprint --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-09-high-altitude-sprint --inspect-obs
```
