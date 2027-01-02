# Fuel-Razor Steppe (drn-03-fuel-razor-steppe)

- **Engine Family**: Drone Swarm Control (`drone-swarm-control` · Continuous 2D Kinematics, State Estimation & Pursuit-Evasion Control)
- **Your Faction**: **Gale Riders** (`gale_riders`) — *Fuel-frugal atmospheric flyers exploiting wind drift and carrier pit stops.*
- **Rivals**: Vector Wing (kalman_intercept_pro: Precision optimal-control pilots computing wind-compensated lead-intercept curves.); Aegis Flock (balanced: Defensive electronic-warfare drones jamming enemy radar while sweeping beacons.)
- **Objective**: Balance fuel conservation, carrier refueling, and high-value beacon captures.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: flight_controller, kalman_tracker, intercept_lead

## World Lore
Tight fuel tanks punish full-burn overshoots; fuel-efficient PD thrust and timely carrier docking win the sortie.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-03-fuel-razor-steppe --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-03-fuel-razor-steppe --inspect-obs
```
