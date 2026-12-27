# API Reference — Obsidian Bastion (`fleet-armada`)

> **Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare | **World**: `flt-12-obsidian-bastion` | **Faction**: `imperium` | **Ticks**: 38
> **Scoring**: Master combined-arms orbital warfare—convoys, shipyards, stealth recon, jamming cones, carrier escorts, and coalition diplomacy—to claim Obsidian Bastion. Scoring weights: combat=1.15, control=1.15, logistics=1.2, ew=1.15. Key mechanics: orbital_sector_graph, strict_radar_fog_of_war, active_radar_ping_vs_silent_stealth, directional_jamming_cones, torpedo_salvos_and_point_defense, exact_fuel_conservation_and_tankers.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"fuel":80,"alloys":95,"intel":12}`
- **`ctx.nodes[0]` fields** (16): `id, name, type, x, y, neighbors, strategicValue, isConvoyOrigin, isConvoyDest, sensed, owner, fuelReserve, buildCooldown, jammedStrength, ownShipCount, visibleEnemyCount`
  - Sample: `{"id":"x01","name":"Imperium Drydock","type":"shipyard","x":8,"y":12,"neighbors":"[3 items]","strategicValue":2.4,"isConvoyOrigin":false,"isConvoyDest":true,"sensed":true,"owner":"imperium","fuelReserve":24,"_moreKeys":4}`
- **`ctx.units[0]` fields** (22): `id, name, shipClass, sectorId, hp, maxHp, fuel, maxFuel, adrift, cargoFuel, maxCargoFuel, cargoOriginSector, silent, pinging, jamming, escortTargetId, firepower, torpedoSalvo, pointDefense, sensorRange, jumpFuel, emission`
  - Sample: `{"id":"imp-car-01","name":"Carrier IMP-CAR-01","shipClass":"carrier","sectorId":"x01","hp":195,"maxHp":195,"fuel":37,"maxFuel":44,"adrift":false,"cargoFuel":6,"maxCargoFuel":12,"cargoOriginSector":null,"_moreKeys":10}`
- **`ctx.extra` keys** (11): `sensorSuite, shipCosts, coalitionAllies, otherFactions, trust, secretObjective, activeCrisis, fleetUpgrades, fleetUpgradeCosts, incomingTorpedoes, activeJammers`
  - Sample: `{"sensorSuite":{"snrTable":"{x01,x02,x03,x04,...}","salvoInterceptProb":[],"targetSalvoSummary":"{ecl-cru-07,ecl-fri-09,ecl-tan-10,tem-cru-11}","fuelReachability":"{imp-car-01,imp-fri-02,imp-fri-03,imp-ste-04,...}","fleetFuelSummary":"{c...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (11)
- `build_ship`: `ctx.act('build_ship', { target: yard.id, item: buildCls })`
- `engage`: `ctx.act('engage', { actorId: u.id, target: eng.enemy.id })`
- `escort`: `ctx.act('escort', { actorId: u.id, target: vip.id })`
- `jam`: `ctx.act('jam', { actorId: u.id, target: eng.enemy.sectorId })`
- `jump`: `ctx.act('jump', { actorId: u.id, to: hop })`
- `ping_radar`: `ctx.act('ping_radar', { actorId: u.id, target: adjSnrTargets[0].sectorId })`
- `refuel`: `ctx.act('refuel', { actorId: u.id, target: needy.id })`
- `repair`: `ctx.act('repair', { actorId: u.id })`
- `stealth`: `ctx.act('stealth', { actorId: u.id, meta: { enable: true } })`
- `upgrade_fleet`: `ctx.act('upgrade_fleet', { item: pickUpg })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `tactical_ops`, `ew_officer`, `logistics`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-12-obsidian-bastion --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
