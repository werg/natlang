# Jetstream Shelf (drn-07-jetstream-shelf)

- **Engine Family**: Drone Swarm Control (`drone-swarm-control` · Continuous 2D Kinematics, State Estimation & Pursuit-Evasion Control)
- **Your Faction**: **Gale Riders** (`gale_riders`) — *Fuel-frugal atmospheric flyers exploiting wind drift and carrier pit stops.*
- **Rivals**: Stratos Swarm (kalman_intercept_pro: High-tempo pursuit interceptors combining lidar locks with aggressive target tagging.); Vector Wing (balanced: Precision optimal-control pilots computing wind-compensated lead-intercept curves.)
- **Objective**: Adapt thrust vectors smoothly to shifting crosswinds without overshooting capture envelopes.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: flight_controller, kalman_tracker, intercept_lead

## World Lore
A high-velocity oscillating jetstream shifts direction every 6 ticks, demanding continuous velocity and wind tracking.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-07-jetstream-shelf --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-07-jetstream-shelf --inspect-obs
```
