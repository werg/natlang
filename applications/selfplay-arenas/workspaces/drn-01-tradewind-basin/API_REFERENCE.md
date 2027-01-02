# API Reference — Tradewind Basin (`drone-swarm-control`)

> **Family**: Drone Swarm Control | **World**: `drn-01-tradewind-basin` | **Faction**: `vector_wing` | **Ticks**: 26
> **Scoring**: Track moving beacons through radar noise, apply wind-compensated lead thrust, and dominate captures. Key mechanics: continuous-2d-kinematics, aerodynamic-drag-and-wind-fields, noisy-radar-vs-active-lidar, kalman-style-state-smoothing, lead-pursuit-intercept-geometry, fuel-optimal-pd-control.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"totalFuel":156,"beaconsCaptured":0,"interceptions":0,"maxThrust":2.8,"arenaSize":100}`
- **`ctx.nodes[0]` fields** (7): `id, obsX, obsY, obsVx, obsVy, value, noiseSigma`
  - Sample: `{"id":"BCN_0","obsX":32.74,"obsY":67.2,"obsVx":0.99,"obsVy":2.74,"value":32,"noiseSigma":2.8}`
- **`ctx.units[0]` fields** (11): `id, role, x, y, vx, vy, fuel, maxFuel, hull, lidarTicks, jammerTicks`
  - Sample: `{"id":"vector_wing_D0","role":"flight_controller","x":10.5,"y":14,"vx":0,"vy":0,"fuel":52,"maxFuel":52,"hull":100,"lidarTicks":0,"jammerTicks":0}`
- **`ctx.extra` keys** (10): `homeX, homeY, windX, windY, drag, captureRadius, captureMaxSpeed, interceptRadius, dockRadius, radarSigma`
  - Sample: `{"homeX":14,"homeY":14,"windX":0.7,"windY":-0.6,"drag":0.88,"captureRadius":6.5,"captureMaxSpeed":6.5,"interceptRadius":7,"dockRadius":10,"radarSigma":2.8}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (7)
- `capture_beacon`: `ctx.act('capture_beacon', { actorId: String(d.id), target: String(tgt.id) })`
- `deploy_jammer`: `ctx.act('deploy_jammer', { target: nodeId })`
- `intercept_target`: `ctx.act('intercept_target', { actorId: String(d.id), target: String(closeEnemy.id) })`
- `ping_lidar`: `ctx.act('ping_lidar', { actorId: String(d.id) })`
- `refuel_dock`: `ctx.act('refuel_dock', { actorId: String(d.id) })`
- `set_thrust`: `ctx.act('set_thrust', { actorId: String(d.id), x: Math.round(ax * 100) / 100, y: Math.round(ay * 100) / 100 })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `flight_controller`, `kalman_tracker`, `intercept_lead`
- Keep **every role directive strictly under 360 chars** and use `await ctx.delegate(role, question, options, evidence)` (max 2 delegations/tick; zero delegations fails verification).
- **Conditional playbook syntax** (evaluated against numeric/boolean keys in `evidence` + specialist-only intel cues like `hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`, `regime_hint`):
  - `if <key> >= <num> prioritize <option>` (supports `>=`, `<=`, `==`, `!=`, `>`, `<`, `=`)
  - `when <signal> avoid <option>` / `when <signal> prioritize <option>` / `when !signal ...`
  - Always pair `prioritize`/`prefer` anchors with `avoid`/`never` guards matching exact option tokens.
  - Example directive: `"if tick >= 18 prioritize endgame_push; when hazard_imminent prioritize defend; when spam_risk avoid repeat; prefer scout_frontier."`

## 4. Shared Tactical Library (`ctx.lib`)
- `ctx.lib.phase(ctx.tick, ctx.maxTicks)` — returns `"early" | "mid" | "late"` progress phase for timing builds vs endgame pivots.
- `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` — persists `seenNodes`, `lastSeenEnemies`, and `unexploredAdj` across fog-of-war ticks.
- `ctx.lib.rankTargets(items, scorer, limit?)` — deterministic top-K target ranking with stable tie-breaking.
- `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` — tracks rival `{ actions, aggression, economy, lastTick }` profiles.
- `ctx.lib.safeAct(ctx, acts, proposal, maxActions?)` — guarded action push with cap, affordability (`meta.cost`), and same-tick deduplication.
- `ctx.lib.compactEvidence(obj, maxKeys?)` — trims delegation `evidence` to small high-signal numeric/boolean keys for weak workers.
- `ctx.lib.chooseDiverseAction(ctx.state, candidates, maxStreak?)` — penalizes single-action streaks to avoid hidden-regime spam decay.

## 5. Typed Runtime & Live Forensics
- `doctrine.ts` executes in NatLang's native TypeScript runtime and is strictly type-checked against **`types.d.ts`** (exact `Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, and `ctx.lib`).
- Return `ActionProposal[]` (max **12 actions/tick**); max **2 `ctx.delegate(...)` calls/tick**; guard array lookups to keep `runtimeErrors === 0`.
```sh
# Print live tick-0 observation & legal action manual JSON:
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world drn-01-tradewind-basin --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
