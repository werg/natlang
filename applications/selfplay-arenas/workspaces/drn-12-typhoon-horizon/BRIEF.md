# Typhoon Horizon (drn-12-typhoon-horizon)

- **Engine Family**: Drone Swarm Control (`drone-swarm-control` · Continuous 2D Kinematics, State Estimation & Pursuit-Evasion Control)
- **Your Faction**: **Vector Wing** (`vector_wing`) — *Precision optimal-control pilots computing wind-compensated lead-intercept curves.*
- **Rivals**: Stratos Swarm (kalman_intercept_pro: High-tempo pursuit interceptors combining lidar locks with aggressive target tagging.); Gale Riders (balanced: Fuel-frugal atmospheric flyers exploiting wind drift and carrier pit stops.); Aegis Flock (kalman_intercept_pro: Defensive electronic-warfare drones jamming enemy radar while sweeping beacons.)
- **Objective**: Generalize Kalman tracking, lead-pursuit kinematics, and fuel docking to an unseen stormy arena.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: flight_controller, kalman_tracker, intercept_lead

## World Lore
An unseen high-wind, high-noise airspace with six fast beacons and tight fuel constraints testing continuous control generalization.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-12-typhoon-horizon --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-12-typhoon-horizon --inspect-obs
```
